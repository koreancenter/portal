import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeInvoiceTotals,
  generateInvoiceNumber,
  resolveEffectiveInvoiceStatus,
} from './invoice';

test('generateInvoiceNumber increments sequential suffix per branch and year', () => {
  const existing = ['INV-HQ-2026-0001', 'INV-HQ-2026-0004', 'INV-JKT-2026-0009'];
  assert.equal(generateInvoiceNumber('HQ', existing, '2026-05-10'), 'INV-HQ-2026-0005');
  assert.equal(generateInvoiceNumber('JKT', existing, '2026-05-10'), 'INV-JKT-2026-0010');
  assert.equal(generateInvoiceNumber(null, existing, '2027-01-01'), 'INV-HQ-2027-0001');
});

test('computeInvoiceTotals respects USD decimals, KRW/IDR integers, discount clamping, and tax', () => {
  const usd = computeInvoiceTotals(
    [
      { description: 'Annual Membership', quantity: 2, unitPrice: 125.5 },
      { description: 'Workshop Fee', quantity: 1, unitPrice: 49.99 },
    ],
    'USD',
    10.0,
    10
  );
  assert.equal(usd.subtotalAmount, 300.99);
  assert.equal(usd.discountAmount, 10);
  assert.equal(usd.taxAmount, 29.1);
  assert.equal(usd.totalAmount, 320.09);

  const krw = computeInvoiceTotals(
    [{ description: '정기 회비', quantity: 1, unitPrice: 100_000 }],
    'KRW',
    150_000, // clamped to subtotal
    10
  );
  assert.equal(krw.discountAmount, 100_000);
  assert.equal(krw.taxAmount, 0);
  assert.equal(krw.totalAmount, 0);

  const idr = computeInvoiceTotals(
    [{ description: 'Iuran Tahunan', quantity: 3, unitPrice: 500_000 }],
    'IDR',
    0,
    11
  );
  assert.equal(idr.subtotalAmount, 1_500_000);
  assert.equal(idr.taxAmount, 165_000);
  assert.equal(idr.totalAmount, 1_665_000);
});

test('resolveEffectiveInvoiceStatus detects overdue issued invoices', () => {
  assert.equal(
    resolveEffectiveInvoiceStatus({ status: 'issued', dueDate: '2026-03-01' }, '2026-03-02'),
    'overdue'
  );
  assert.equal(
    resolveEffectiveInvoiceStatus({ status: 'issued', dueDate: '2026-03-05' }, '2026-03-02'),
    'issued'
  );
  assert.equal(
    resolveEffectiveInvoiceStatus({ status: 'paid', dueDate: '2026-01-01' }, '2026-03-02'),
    'paid'
  );
});
