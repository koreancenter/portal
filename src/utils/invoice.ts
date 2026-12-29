import type {
  CurrencyCode,
  Invoice,
  InvoiceLineItem,
  InvoiceStatus,
} from '../types';
import { normalizeCurrencyAmount } from './finance';

export const VALID_INVOICE_STATUSES: readonly InvoiceStatus[] = [
  'draft',
  'issued',
  'paid',
  'overdue',
  'void',
] as const;

export function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return (
    value === 'draft' ||
    value === 'issued' ||
    value === 'paid' ||
    value === 'overdue' ||
    value === 'void'
  );
}

/**
 * Generates a sequential invoice number: INV-<BRANCH>-<YEAR>-<0001>
 */
export function generateInvoiceNumber(
  branchCode: string | null | undefined,
  existingNumbers: string[],
  issueDate?: string
): string {
  const code = (branchCode || 'HQ').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'HQ';
  const year =
    issueDate && /^\d{4}/.test(issueDate) ? issueDate.slice(0, 4) : String(new Date().getFullYear());
  const prefix = `INV-${code}-${year}-`;
  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (num.toUpperCase().startsWith(prefix)) {
      const seq = Number.parseInt(num.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

/**
 * Computes line item amounts, subtotal, tax, and grand total using currency precision.
 */
export function computeInvoiceTotals(
  rawItems: Array<{ id?: string; description: string; quantity: number; unitPrice: number }>,
  currency: CurrencyCode,
  discountAmount = 0,
  taxRate = 0
): {
  lineItems: InvoiceLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
} {
  const lineItems: InvoiceLineItem[] = rawItems.map((item, idx) => {
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
    const unit = Number.isFinite(item.unitPrice) && item.unitPrice >= 0
      ? normalizeCurrencyAmount(item.unitPrice, currency)
      : 0;
    const amount = normalizeCurrencyAmount(qty * unit, currency);
    return {
      id: item.id || `li-${idx + 1}`,
      description: String(item.description || '').trim(),
      quantity: qty,
      unitPrice: unit,
      amount,
    };
  });

  const subtotalAmount = normalizeCurrencyAmount(
    lineItems.reduce((sum, item) => sum + item.amount, 0),
    currency
  );
  const clampedDiscount = Math.min(
    subtotalAmount,
    Math.max(0, normalizeCurrencyAmount(Number(discountAmount) || 0, currency))
  );
  const taxableBase = normalizeCurrencyAmount(subtotalAmount - clampedDiscount, currency);
  const safeTaxRate = Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100
    ? Math.round(taxRate * 100) / 100
    : 0;
  const taxAmount = normalizeCurrencyAmount((taxableBase * safeTaxRate) / 100, currency);
  const totalAmount = normalizeCurrencyAmount(taxableBase + taxAmount, currency);

  return {
    lineItems,
    subtotalAmount,
    discountAmount: clampedDiscount,
    taxRate: safeTaxRate,
    taxAmount,
    totalAmount,
  };
}

/**
 * Resolves effective display status (marks 'issued' invoices past dueDate as 'overdue').
 */
export function resolveEffectiveInvoiceStatus(
  invoice: Pick<Invoice, 'status' | 'dueDate'>,
  todayDate = new Date().toISOString().slice(0, 10)
): InvoiceStatus {
  if (invoice.status === 'issued' && invoice.dueDate && invoice.dueDate < todayDate) {
    return 'overdue';
  }
  return invoice.status;
}
