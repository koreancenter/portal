import assert from 'node:assert/strict';
import test from 'node:test';
import type { FinanceAccount, FinanceTransaction } from '../types';
import {
  buildFinanceLedger,
  buildFinanceSettlement,
  computeBalanceSummaries,
  exportFinanceLedgerCsv,
  formatCurrencyAmount,
  normalizeCurrencyAmount,
} from './finance';

const ACCOUNTS: FinanceAccount[] = [
  {
    id: 'acc-krw-bank',
    groupCode: null,
    name: '서울 본부 KRW 통장',
    accountType: 'bank',
    currency: 'KRW',
    openingBalance: 1_000_000,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'acc-krw-cash',
    groupCode: null,
    name: '서울 본부 KRW 현금',
    accountType: 'cash',
    currency: 'KRW',
    openingBalance: 200_000,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'acc-usd-bank',
    groupCode: null,
    name: 'Global USD Bank',
    accountType: 'bank',
    currency: 'USD',
    openingBalance: 500.25,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'acc-idr-cash',
    groupCode: 'JKT',
    name: 'Jakarta IDR Cash',
    accountType: 'cash',
    currency: 'IDR',
    openingBalance: 5_000_000,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const TRANSACTIONS: FinanceTransaction[] = [
  {
    id: 'tx-1',
    groupCode: null,
    accountId: 'acc-krw-bank',
    transactionDate: '2026-01-05',
    category: '회비',
    description: '1월 정기 회비',
    incomeAmount: 500_000,
    expenseAmount: 0,
    currency: 'KRW',
    createdBy: 'kcn-admin',
    createdAt: '2026-01-05T01:00:00.000Z',
    updatedAt: '2026-01-05T01:00:00.000Z',
  },
  {
    id: 'tx-2',
    groupCode: null,
    accountId: 'acc-krw-cash',
    transactionDate: '2026-01-10',
    category: '운영비',
    description: '사무용품 구매',
    incomeAmount: 0,
    expenseAmount: 50_000,
    currency: 'KRW',
    createdBy: 'kcn-admin',
    createdAt: '2026-01-10T02:00:00.000Z',
    updatedAt: '2026-01-10T02:00:00.000Z',
  },
  {
    id: 'tx-3',
    groupCode: null,
    accountId: 'acc-krw-bank',
    transactionDate: '2026-04-02',
    category: '행사비',
    description: '봄 정기 포럼 대관',
    incomeAmount: 0,
    expenseAmount: 300_000,
    currency: 'KRW',
    createdBy: 'kcn-admin',
    createdAt: '2026-04-02T03:00:00.000Z',
    updatedAt: '2026-04-02T03:00:00.000Z',
  },
  {
    id: 'tx-4',
    groupCode: null,
    accountId: 'acc-usd-bank',
    transactionDate: '2026-02-14',
    category: '후원금',
    description: 'Partner Grant',
    incomeAmount: 1200.5,
    expenseAmount: 0,
    currency: 'USD',
    createdBy: 'kcn-admin',
    createdAt: '2026-02-14T04:00:00.000Z',
    updatedAt: '2026-02-14T04:00:00.000Z',
  },
  {
    id: 'tx-5',
    groupCode: 'JKT',
    accountId: 'acc-idr-cash',
    transactionDate: '2026-02-20',
    category: '운영비',
    description: 'Office Supplies',
    incomeAmount: 0,
    expenseAmount: 750_000,
    currency: 'IDR',
    createdBy: 'kcn-admin',
    createdAt: '2026-02-20T05:00:00.000Z',
    updatedAt: '2026-02-20T05:00:00.000Z',
  },
];

test('normalizeCurrencyAmount and formatCurrencyAmount respect currency decimals', () => {
  assert.equal(normalizeCurrencyAmount(12.346, 'USD'), 12.35);
  assert.equal(normalizeCurrencyAmount(1234.6, 'KRW'), 1235);
  assert.equal(normalizeCurrencyAmount(999.4, 'IDR'), 999);
  assert.equal(formatCurrencyAmount(1250.5, 'USD', 'en'), '$1,250.50');
  assert.equal(formatCurrencyAmount(-50000, 'KRW', 'ko'), '-₩50,000');
  assert.equal(formatCurrencyAmount(5000000, 'IDR', 'en'), 'Rp 5,000,000');
});

test('computeBalanceSummaries separates bank and cash balances per currency', () => {
  const summaries = computeBalanceSummaries(ACCOUNTS, TRANSACTIONS);
  assert.equal(summaries.KRW.bankBalance, 1_200_000);
  assert.equal(summaries.KRW.cashBalance, 150_000);
  assert.equal(summaries.KRW.totalBalance, 1_350_000);
  assert.equal(summaries.USD.bankBalance, 1700.75);
  assert.equal(summaries.USD.cashBalance, 0);
  assert.equal(summaries.IDR.bankBalance, 0);
  assert.equal(summaries.IDR.cashBalance, 4_250_000);
});

test('buildFinanceLedger calculates running balance and respects date/accountType filters', () => {
  const allKrw = buildFinanceLedger(ACCOUNTS, TRANSACTIONS, { currency: 'KRW' });
  assert.equal(allKrw.openingBalance, 1_200_000);
  assert.equal(allKrw.rows.length, 3);
  assert.equal(allKrw.rows[0].runningBalance, 1_700_000);
  assert.equal(allKrw.rows[1].runningBalance, 1_650_000);
  assert.equal(allKrw.rows[2].runningBalance, 1_350_000);
  assert.equal(allKrw.closingBalance, 1_350_000);

  const bankOnly = buildFinanceLedger(ACCOUNTS, TRANSACTIONS, {
    currency: 'KRW',
    accountType: 'bank',
    fromDate: '2026-02-01',
  });
  assert.equal(bankOnly.openingBalance, 1_500_000);
  assert.equal(bankOnly.rows.length, 1);
  assert.equal(bankOnly.rows[0].runningBalance, 1_200_000);
});

test('buildFinanceSettlement computes weekly, monthly, quarterly, and annual reports', () => {
  const quarterly = buildFinanceSettlement(ACCOUNTS, TRANSACTIONS, 'KRW', 'quarterly', 2026);
  assert.equal(quarterly.length, 2);
  assert.equal(quarterly[0].key, '2026-Q2');
  assert.equal(quarterly[0].openingBalance, 1_650_000);
  assert.equal(quarterly[0].closingBalance, 1_350_000);
  assert.equal(quarterly[0].bankClosingBalance, 1_200_000);
  assert.equal(quarterly[0].cashClosingBalance, 150_000);

  assert.equal(quarterly[1].key, '2026-Q1');
  assert.equal(quarterly[1].totalIncome, 500_000);
  assert.equal(quarterly[1].totalExpense, 50_000);

  const annual = buildFinanceSettlement(ACCOUNTS, TRANSACTIONS, 'KRW', 'annual');
  assert.equal(annual.length, 1);
  assert.equal(annual[0].key, '2026');
  assert.equal(annual[0].netChange, 150_000);

  const weekly = buildFinanceSettlement(ACCOUNTS, TRANSACTIONS, 'KRW', 'weekly', 2026);
  assert.equal(weekly.length, 2); // Jan 5 and Jan 10 are both in 2026-W02, Apr 2 is 2026-W14
  assert.equal(weekly[0].key, '2026-W14');
  assert.equal(weekly[1].key, '2026-W02');
});

test('exportFinanceLedgerCsv escapes cells and prepends UTF-8 BOM', () => {
  const { rows } = buildFinanceLedger(ACCOUNTS, TRANSACTIONS, { currency: 'KRW' });
  const csv = exportFinanceLedgerCsv(rows);
  assert.ok(csv.startsWith('\uFEFFDate,Account,AccountType,Currency'));
  assert.ok(csv.includes('1월 정기 회비'));
});
