import { DEFAULT_DOCUMENT_DESIGN } from '../../../src/data/seedData';
import type {
  DocumentDesign,
  FinanceTransaction,
  Invoice,
  InvoiceBillToSnapshot,
  InvoiceLineItem,
} from '../../../src/types';
import { sanitizeDocumentDesign } from '../../../src/utils/designAssets';
import { isCurrencyCode, isValidDateOnly } from '../../../src/utils/finance';
import {
  computeInvoiceTotals,
  generateInvoiceNumber,
  isInvoiceStatus,
} from '../../../src/utils/invoice';
import {
  canManageFinanceScope,
  canViewFinanceScope,
  mapFinanceAccountRow,
  mapFinanceTxRow,
  type ApiHandlerContext,
} from './types';

export async function handleInvoiceRoutes(ctx: ApiHandlerContext): Promise<Response | null> {
  const { db, request, path, method, user, json, readJsonObject, insertAudit, safeParseJson, toHex, rowToMember } = ctx;

  if (!path.startsWith('/api/invoices')) return null;

  const mapInvoiceRow = (row: Record<string, unknown>): Invoice => ({
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    groupCode: row.group_code ? String(row.group_code) : null,
    memberId: String(row.member_id),
    billTo: safeParseJson<InvoiceBillToSnapshot>(String(row.bill_to_snapshot_json || '{}'), {
      memberId: String(row.member_id),
      fullName: '',
      organization: '',
      title: '',
      email: '',
      phone: '',
      branchCode: '',
    }),
    currency: isCurrencyCode(row.currency) ? row.currency : 'KRW',
    issueDate: String(row.issue_date),
    dueDate: String(row.due_date),
    status: isInvoiceStatus(row.status) ? row.status : 'draft',
    lineItems: safeParseJson<InvoiceLineItem[]>(String(row.line_items_json || '[]'), []),
    subtotalAmount: Number(row.subtotal_amount) || 0,
    discountAmount: Number(row.discount_amount) || 0,
    taxRate: Number(row.tax_rate) || 0,
    taxAmount: Number(row.tax_amount) || 0,
    totalAmount: Number(row.total_amount) || 0,
    paymentInstructions: String(row.payment_instructions || ''),
    notes: String(row.notes || ''),
    design: sanitizeDocumentDesign(
      safeParseJson<Partial<DocumentDesign>>(String(row.design_json || '{}'), {}),
      DEFAULT_DOCUMENT_DESIGN
    ),
    paidAt: row.paid_at ? String(row.paid_at) : null,
    paidAccountId: row.paid_account_id ? String(row.paid_account_id) : null,
    linkedTransactionId: row.linked_transaction_id ? String(row.linked_transaction_id) : null,
    verificationToken: row.verification_token ? String(row.verification_token) : null,
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

  const canViewInvoice = (inv: Invoice): boolean => {
    if (user.role === 'admin') return true;
    if (inv.memberId === user.id) return true;
    return canViewFinanceScope(ctx, inv.groupCode);
  };

  if (path === '/api/invoices' && method === 'GET') {
    const res = await db
      .prepare('SELECT * FROM invoices ORDER BY issue_date DESC, created_at DESC')
      .all<Record<string, unknown>>();
    const invoices = res.results.map(mapInvoiceRow).filter(canViewInvoice);
    return json({ invoices });
  }

  if (path === '/api/invoices' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Invoice payload must be a JSON object.' }, 400);

    const existingId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : '';
    const existingRow = existingId
      ? await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(existingId).first<Record<string, unknown>>()
      : null;
    if (existingId && !existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = existingRow ? mapInvoiceRow(existingRow) : null;

    const rawGroupCode =
      body.groupCode !== undefined
        ? typeof body.groupCode === 'string' && body.groupCode.trim()
          ? body.groupCode.trim()
          : null
        : existing?.groupCode ?? null;

    if (!canManageFinanceScope(ctx, rawGroupCode) || (existing && !canManageFinanceScope(ctx, existing.groupCode))) {
      return json({ error: 'Administrator or group administrator privileges required.' }, 403);
    }

    const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : existing?.memberId || '';
    const memberRow = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first<Record<string, unknown>>();
    if (!memberRow) return json({ error: 'Selected member does not exist.' }, 400);
    const member = rowToMember(memberRow);

    const currency = body.currency ?? existing?.currency;
    if (!isCurrencyCode(currency)) return json({ error: 'Currency must be USD, KRW, or IDR.' }, 400);

    const issueDate = body.issueDate ?? existing?.issueDate;
    const dueDate = body.dueDate ?? existing?.dueDate;
    if (!isValidDateOnly(issueDate) || !isValidDateOnly(dueDate)) {
      return json({ error: 'Valid issue date and due date (YYYY-MM-DD) are required.' }, 400);
    }

    const rawItems = Array.isArray(body.lineItems) ? body.lineItems : [];
    const normalizedInputItems = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `li-${idx + 1}`,
        description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
        quantity: Number(item.quantity ?? 1),
        unitPrice: Number(item.unitPrice ?? 0),
      }))
      .filter((item) => item.description.length > 0 && item.quantity > 0);
    if (normalizedInputItems.length === 0) {
      return json({ error: 'At least one invoice line item with description is required.' }, 400);
    }

    const totals = computeInvoiceTotals(
      normalizedInputItems,
      currency,
      Number(body.discountAmount ?? 0),
      Number(body.taxRate ?? 0)
    );
    const nextStatus =
      body.status !== undefined && isInvoiceStatus(body.status)
        ? body.status
        : existing?.status ?? 'draft';

    const billTo: InvoiceBillToSnapshot = {
      memberId: member.id,
      fullName: member.fullName,
      organization: member.organization,
      title: member.title,
      email: member.email,
      phone: member.phone,
      branchCode: member.branchCode,
    };

    const design = sanitizeDocumentDesign(
      body.design && typeof body.design === 'object' ? (body.design as Partial<DocumentDesign>) : {},
      existing?.design ?? DEFAULT_DOCUMENT_DESIGN
    );
    const paymentInstructions =
      typeof body.paymentInstructions === 'string' ? body.paymentInstructions.trim().slice(0, 1000) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
    const now = new Date().toISOString();

    if (existing) {
      const invoiceNumber =
        typeof body.invoiceNumber === 'string' && body.invoiceNumber.trim()
          ? body.invoiceNumber.trim().slice(0, 40)
          : existing.invoiceNumber;
      await db
        .prepare(
          `UPDATE invoices
           SET invoice_number = ?, group_code = ?, member_id = ?, bill_to_snapshot_json = ?,
               currency = ?, issue_date = ?, due_date = ?, status = ?, line_items_json = ?,
               subtotal_amount = ?, discount_amount = ?, tax_rate = ?, tax_amount = ?, total_amount = ?,
               payment_instructions = ?, notes = ?, design_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          invoiceNumber,
          rawGroupCode,
          member.id,
          JSON.stringify(billTo),
          currency,
          issueDate,
          dueDate,
          nextStatus,
          JSON.stringify(totals.lineItems),
          totals.subtotalAmount,
          totals.discountAmount,
          totals.taxRate,
          totals.taxAmount,
          totals.totalAmount,
          paymentInstructions,
          notes,
          JSON.stringify(design),
          now,
          existing.id
        )
        .run();
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'invoice_updated',
        targetId: existing.id,
        detail: `Updated invoice ${invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
        jurisdiction: 'GLOBAL',
      });
      const updated = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(existing.id).first<Record<string, unknown>>();
      return json({ invoice: mapInvoiceRow(updated!) });
    }

    const existingNumsRes = await db.prepare('SELECT invoice_number FROM invoices').all<{ invoice_number: string }>();
    const invoiceNumber =
      typeof body.invoiceNumber === 'string' && body.invoiceNumber.trim()
        ? body.invoiceNumber.trim().slice(0, 40)
        : generateInvoiceNumber(
            rawGroupCode ?? member.branchCode,
            existingNumsRes.results.map((r) => r.invoice_number),
            issueDate
          );
    const id = `inv-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    const verificationToken = `invv-${toHex(crypto.getRandomValues(new Uint8Array(8)))}`;

    await db
      .prepare(
        `INSERT INTO invoices (
          id, invoice_number, group_code, member_id, bill_to_snapshot_json,
          currency, issue_date, due_date, status, line_items_json,
          subtotal_amount, discount_amount, tax_rate, tax_amount, total_amount,
          payment_instructions, notes, design_json, verification_token,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        invoiceNumber,
        rawGroupCode,
        member.id,
        JSON.stringify(billTo),
        currency,
        issueDate,
        dueDate,
        nextStatus,
        JSON.stringify(totals.lineItems),
        totals.subtotalAmount,
        totals.discountAmount,
        totals.taxRate,
        totals.taxAmount,
        totals.totalAmount,
        paymentInstructions,
        notes,
        JSON.stringify(design),
        verificationToken,
        user.loginId,
        now,
        now
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_created',
      targetId: id,
      detail: `Created invoice ${invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
      jurisdiction: 'GLOBAL',
    });
    const created = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ invoice: mapInvoiceRow(created!) }, 201);
  }

  const invoiceStatusMatch = /^\/api\/invoices\/([A-Za-z0-9_-]+)\/status$/.exec(path);
  if (invoiceStatusMatch && method === 'POST') {
    const id = invoiceStatusMatch[1];
    const existingRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = mapInvoiceRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to update this invoice.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body || !isInvoiceStatus(body.status)) {
      return json({ error: 'Valid invoice status is required.' }, 400);
    }
    const now = new Date().toISOString();
    let paidAt = existing.paidAt ?? null;
    let paidAccountId = existing.paidAccountId ?? null;
    let linkedTransactionId = existing.linkedTransactionId ?? null;
    let createdTx: FinanceTransaction | undefined;

    if (body.status === 'paid') {
      paidAt = paidAt || now;
      const accountId = typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : null;
      if (body.recordToFinance && accountId && !linkedTransactionId) {
        const accRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(accountId).first<Record<string, unknown>>();
        if (!accRow) return json({ error: 'Selected finance account does not exist.' }, 400);
        const acc = mapFinanceAccountRow(accRow);
        if (acc.currency !== existing.currency) {
          return json({ error: `Account currency (${acc.currency}) must match invoice currency (${existing.currency}).` }, 400);
        }
        if (!canManageFinanceScope(ctx, acc.groupCode)) {
          return json({ error: 'You do not have permission to post income to the selected account.' }, 403);
        }
        const txId = `ftx-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
        const txDate = now.slice(0, 10);
        const txDesc = `${existing.invoiceNumber} · ${existing.billTo.fullName} (${existing.billTo.organization})`;
        await db
          .prepare(
            `INSERT INTO finance_transactions (
              id, group_code, account_id, transaction_date, category, description,
              income_amount, expense_amount, currency, reference_invoice_id,
              created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
          )
          .bind(
            txId,
            acc.groupCode,
            acc.id,
            txDate,
            '인보이스 수납',
            txDesc,
            existing.totalAmount,
            acc.currency,
            existing.id,
            user.loginId,
            now,
            now
          )
          .run();
        paidAccountId = acc.id;
        linkedTransactionId = txId;
        const txRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(txId).first<Record<string, unknown>>();
        if (txRow) createdTx = mapFinanceTxRow(txRow);
      }
    }

    await db
      .prepare(
        `UPDATE invoices
         SET status = ?, paid_at = ?, paid_account_id = ?, linked_transaction_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(body.status, paidAt, paidAccountId, linkedTransactionId, now, id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_status_updated',
      targetId: id,
      detail: `Changed invoice ${existing.invoiceNumber} status to ${body.status}${linkedTransactionId ? ` (linked tx ${linkedTransactionId})` : ''}`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ invoice: mapInvoiceRow(updatedRow!), ...(createdTx ? { transaction: createdTx } : {}) });
  }

  const invoiceMatch = /^\/api\/invoices\/([A-Za-z0-9_-]+)$/.exec(path);
  if (invoiceMatch && method === 'DELETE') {
    const id = invoiceMatch[1];
    const existingRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = mapInvoiceRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this invoice.' }, 403);
    }
    await db.prepare('DELETE FROM invoices WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_deleted',
      targetId: id,
      detail: `Deleted invoice ${existing.invoiceNumber}`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  return null;
}
