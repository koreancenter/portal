import {
  isCurrencyCode,
  isFinanceAccountType,
  isValidDateOnly,
  normalizeCurrencyAmount,
} from '../../../src/utils/finance';
import {
  canManageFinanceScope,
  canViewFinanceScope,
  mapFinanceAccountRow,
  mapFinanceTxRow,
  type ApiHandlerContext,
} from './types';

export async function handleFinanceRoutes(ctx: ApiHandlerContext): Promise<Response | null> {
  const { db, request, path, method, user, json, readJsonObject, insertAudit, toHex } = ctx;

  if (path === '/api/finance/ledger' && method === 'GET') {
    const [accRes, txRes] = await Promise.all([
      db.prepare('SELECT * FROM finance_accounts ORDER BY currency ASC, account_type ASC, name ASC').all<Record<string, unknown>>(),
      db.prepare('SELECT * FROM finance_transactions ORDER BY transaction_date ASC, created_at ASC, id ASC').all<Record<string, unknown>>(),
    ]);
    const accounts = accRes.results.map(mapFinanceAccountRow).filter((a) => canViewFinanceScope(ctx, a.groupCode));
    const allowedAccountIds = new Set(accounts.map((a) => a.id));
    const transactions = txRes.results
      .map(mapFinanceTxRow)
      .filter((tx) => allowedAccountIds.has(tx.accountId) && canViewFinanceScope(ctx, tx.groupCode));
    return json({ accounts, transactions });
  }

  if (path === '/api/finance/accounts' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Finance account payload must be a JSON object.' }, 400);
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const accountType = body.accountType;
    const currency = body.currency;
    const rawGroupCode = typeof body.groupCode === 'string' && body.groupCode.trim() ? body.groupCode.trim() : null;
    if (!name) return json({ error: 'Account name is required.' }, 400);
    if (!isFinanceAccountType(accountType)) return json({ error: 'Account type must be bank or cash.' }, 400);
    if (!isCurrencyCode(currency)) return json({ error: 'Currency must be USD, KRW, or IDR.' }, 400);
    if (!canManageFinanceScope(ctx, rawGroupCode)) {
      return json({ error: 'Administrator or group administrator privileges required.' }, 403);
    }
    const openingBalance = normalizeCurrencyAmount(Number(body.openingBalance ?? 0), currency);
    if (!Number.isFinite(openingBalance)) return json({ error: 'Invalid opening balance.' }, 400);

    const now = new Date().toISOString();
    const id = `acc-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    await db
      .prepare(
        `INSERT INTO finance_accounts (id, group_code, name, account_type, currency, opening_balance, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .bind(id, rawGroupCode, name, accountType, currency, openingBalance, now, now)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_created',
      targetId: id,
      detail: `Created ${currency} ${accountType} account "${name}"`,
      jurisdiction: 'GLOBAL',
    });
    const row = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ account: mapFinanceAccountRow(row!) }, 201);
  }

  const financeAccountMatch = /^\/api\/finance\/accounts\/([A-Za-z0-9_-]+)$/.exec(path);
  if (financeAccountMatch && method === 'PATCH') {
    const id = financeAccountMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Finance account not found.' }, 404);
    const existing = mapFinanceAccountRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to update this account.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Finance account patch must be a JSON object.' }, 400);
    const nextName = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name;
    const nextType = body.accountType !== undefined && isFinanceAccountType(body.accountType) ? body.accountType : existing.accountType;
    const nextOpening =
      body.openingBalance !== undefined
        ? normalizeCurrencyAmount(Number(body.openingBalance), existing.currency)
        : existing.openingBalance;
    const nextActive = typeof body.isActive === 'boolean' ? body.isActive : existing.isActive;
    const now = new Date().toISOString();

    await db
      .prepare(
        `UPDATE finance_accounts
         SET name = ?, account_type = ?, opening_balance = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(nextName, nextType, nextOpening, nextActive ? 1 : 0, now, id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_updated',
      targetId: id,
      detail: `Updated ${existing.currency} account "${nextName}"`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ account: mapFinanceAccountRow(updatedRow!) });
  }

  if (financeAccountMatch && method === 'DELETE') {
    const id = financeAccountMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Finance account not found.' }, 404);
    const existing = mapFinanceAccountRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this account.' }, 403);
    }
    const txCount = await db
      .prepare('SELECT COUNT(*) AS cnt FROM finance_transactions WHERE account_id = ?')
      .bind(id)
      .first<{ cnt: number }>();
    if ((txCount?.cnt ?? 0) > 0) {
      return json({ error: 'Cannot delete an account that still has ledger transactions.' }, 409);
    }
    await db.prepare('DELETE FROM finance_accounts WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_deleted',
      targetId: id,
      detail: `Deleted ${existing.currency} account "${existing.name}"`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  if (path === '/api/finance/transactions' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Transaction payload must be a JSON object.' }, 400);
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const accountRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(accountId).first<Record<string, unknown>>();
    if (!accountRow) return json({ error: 'Selected account does not exist.' }, 400);
    const account = mapFinanceAccountRow(accountRow);
    if (!canManageFinanceScope(ctx, account.groupCode)) {
      return json({ error: 'You do not have permission to record transactions for this account.' }, 403);
    }
    const transactionDate = body.transactionDate;
    if (!isValidDateOnly(transactionDate)) return json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' }, 400);
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 60) : '';
    if (!category) return json({ error: 'Category is required.' }, 400);
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    const incomeAmount = normalizeCurrencyAmount(Number(body.incomeAmount ?? 0), account.currency);
    const expenseAmount = normalizeCurrencyAmount(Number(body.expenseAmount ?? 0), account.currency);
    if (incomeAmount < 0 || expenseAmount < 0 || (incomeAmount === 0 && expenseAmount === 0)) {
      return json({ error: 'Enter a positive income or expense amount.' }, 400);
    }
    const referenceInvoiceId =
      typeof body.referenceInvoiceId === 'string' && body.referenceInvoiceId.trim()
        ? body.referenceInvoiceId.trim()
        : null;

    const now = new Date().toISOString();
    const id = `ftx-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
    await db
      .prepare(
        `INSERT INTO finance_transactions (
          id, group_code, account_id, transaction_date, category, description,
          income_amount, expense_amount, currency, reference_invoice_id,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        account.groupCode,
        account.id,
        transactionDate,
        category,
        description,
        incomeAmount,
        expenseAmount,
        account.currency,
        referenceInvoiceId,
        user.loginId,
        now,
        now
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_created',
      targetId: id,
      detail: `Recorded ${account.currency} ${category} (${transactionDate}) +${incomeAmount} / -${expenseAmount}`,
      jurisdiction: 'GLOBAL',
    });
    const row = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ transaction: mapFinanceTxRow(row!) }, 201);
  }

  const financeTxMatch = /^\/api\/finance\/transactions\/([A-Za-z0-9_-]+)$/.exec(path);
  if (financeTxMatch && method === 'PATCH') {
    const id = financeTxMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Transaction not found.' }, 404);
    const existing = mapFinanceTxRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to update this transaction.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Transaction patch must be a JSON object.' }, 400);
    const nextAccountId =
      typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : existing.accountId;
    const accountRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(nextAccountId).first<Record<string, unknown>>();
    if (!accountRow) return json({ error: 'Selected account does not exist.' }, 400);
    const account = mapFinanceAccountRow(accountRow);
    if (!canManageFinanceScope(ctx, account.groupCode)) {
      return json({ error: 'You do not have permission to move this transaction to the selected account.' }, 403);
    }
    const nextDate = body.transactionDate !== undefined ? body.transactionDate : existing.transactionDate;
    if (!isValidDateOnly(nextDate)) return json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' }, 400);
    const nextCategory =
      typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 60) : existing.category;
    const nextDescription =
      typeof body.description === 'string' ? body.description.trim().slice(0, 300) : existing.description;
    const nextIncome = normalizeCurrencyAmount(
      body.incomeAmount !== undefined ? Number(body.incomeAmount) : existing.incomeAmount,
      account.currency
    );
    const nextExpense = normalizeCurrencyAmount(
      body.expenseAmount !== undefined ? Number(body.expenseAmount) : existing.expenseAmount,
      account.currency
    );
    if (nextIncome < 0 || nextExpense < 0 || (nextIncome === 0 && nextExpense === 0)) {
      return json({ error: 'Enter a positive income or expense amount.' }, 400);
    }
    const now = new Date().toISOString();
    await db
      .prepare(
        `UPDATE finance_transactions
         SET group_code = ?, account_id = ?, transaction_date = ?, category = ?, description = ?,
             income_amount = ?, expense_amount = ?, currency = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        account.groupCode,
        account.id,
        nextDate,
        nextCategory,
        nextDescription,
        nextIncome,
        nextExpense,
        account.currency,
        now,
        id
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_updated',
      targetId: id,
      detail: `Updated ${account.currency} ${nextCategory} (${nextDate}) +${nextIncome} / -${nextExpense}`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ transaction: mapFinanceTxRow(updatedRow!) });
  }

  if (financeTxMatch && method === 'DELETE') {
    const id = financeTxMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Transaction not found.' }, 404);
    const existing = mapFinanceTxRow(existingRow);
    if (!canManageFinanceScope(ctx, existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this transaction.' }, 403);
    }
    await db.prepare('DELETE FROM finance_transactions WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_deleted',
      targetId: id,
      detail: `Deleted ${existing.currency} ${existing.category} (${existing.transactionDate})`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  return null;
}
