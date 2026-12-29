import type {
  CurrencyCode,
  FinanceAccount,
  FinanceAccountType,
  FinanceBalanceSummary,
  FinanceCategoryAggregate,
  FinanceLedgerRow,
  FinanceSettlementBucket,
  FinanceSettlementPeriod,
  FinanceTransaction,
  Locale,
} from '../types';

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = ['KRW', 'USD', 'IDR'] as const;

export const CURRENCY_META: Record<
  CurrencyCode,
  { symbol: string; decimals: number; label: string }
> = {
  USD: { symbol: '$', decimals: 2, label: 'USD ($)' },
  KRW: { symbol: '₩', decimals: 0, label: 'KRW (₩)' },
  IDR: { symbol: 'Rp', decimals: 0, label: 'IDR (Rp)' },
};

export const DEFAULT_FINANCE_CATEGORIES = [
  '회비',
  '후원금',
  '행사수입',
  '운영비',
  '행사비',
  '인건비',
  '임차료',
  '교통/출장비',
  '기타',
] as const;

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return value === 'USD' || value === 'KRW' || value === 'IDR';
}

export function isFinanceAccountType(value: unknown): value is FinanceAccountType {
  return value === 'bank' || value === 'cash';
}

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Rounds an amount to the currency's canonical precision (2 decimals for USD, integer for KRW/IDR).
 */
export function normalizeCurrencyAmount(amount: number, currency: CurrencyCode): number {
  if (!Number.isFinite(amount)) return 0;
  const decimals = CURRENCY_META[currency].decimals;
  if (decimals === 0) return Math.round(amount);
  const factor = 10 ** decimals;
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

/**
 * Formats a numeric amount according to currency rules and locale.
 */
export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode,
  locale: Locale = 'ko'
): string {
  const normalized = normalizeCurrencyAmount(amount, currency);
  const decimals = CURRENCY_META[currency].decimals;
  const intlLocale = locale === 'ko' ? 'ko-KR' : locale === 'id' ? 'id-ID' : 'en-US';
  const absFormatted = new Intl.NumberFormat(intlLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(normalized));
  const sign = normalized < 0 ? '-' : '';
  const symbol = CURRENCY_META[currency].symbol;
  return currency === 'IDR' ? `${sign}${symbol} ${absFormatted}` : `${sign}${symbol}${absFormatted}`;
}

function compareTransactionsChronologically(a: FinanceTransaction, b: FinanceTransaction): number {
  if (a.transactionDate !== b.transactionDate) {
    return a.transactionDate.localeCompare(b.transactionDate);
  }
  if (a.createdAt !== b.createdAt) {
    return a.createdAt.localeCompare(b.createdAt);
  }
  return a.id.localeCompare(b.id);
}

/**
 * Computes running balances per account (and across filtered accounts) for a single currency.
 * Returns rows sorted chronologically (oldest -> newest) with accurate running balances.
 */
export function buildFinanceLedger(
  accounts: FinanceAccount[],
  transactions: FinanceTransaction[],
  options: {
    currency: CurrencyCode;
    accountType?: FinanceAccountType | 'all';
    accountId?: string | 'all';
    fromDate?: string;
    toDate?: string;
    category?: string;
    search?: string;
  }
): {
  rows: FinanceLedgerRow[];
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  closingBalance: number;
} {
  const { currency, accountType = 'all', accountId = 'all', fromDate, toDate, category, search } = options;

  const matchingAccounts = accounts.filter((acc) => {
    if (acc.currency !== currency) return false;
    if (accountType !== 'all' && acc.accountType !== accountType) return false;
    if (accountId !== 'all' && acc.id !== accountId) return false;
    return true;
  });

  const accountMap = new Map<string, FinanceAccount>(matchingAccounts.map((acc) => [acc.id, acc]));
  const baseOpening = normalizeCurrencyAmount(
    matchingAccounts.reduce((sum, acc) => sum + normalizeCurrencyAmount(acc.openingBalance, currency), 0),
    currency
  );

  const relevantTx = transactions
    .filter((tx) => tx.currency === currency && accountMap.has(tx.accountId))
    .slice()
    .sort(compareTransactionsChronologically);

  let running = baseOpening;
  let periodOpening = baseOpening;
  let totalIncome = 0;
  let totalExpense = 0;
  const rows: FinanceLedgerRow[] = [];
  const normalizedSearch = (search || '').trim().toLowerCase();
  const normalizedCategory = (category || '').trim();

  for (const tx of relevantTx) {
    const income = normalizeCurrencyAmount(tx.incomeAmount, currency);
    const expense = normalizeCurrencyAmount(tx.expenseAmount, currency);
    const net = normalizeCurrencyAmount(income - expense, currency);

    if (fromDate && tx.transactionDate < fromDate) {
      running = normalizeCurrencyAmount(running + net, currency);
      periodOpening = running;
      continue;
    }

    if (toDate && tx.transactionDate > toDate) {
      continue;
    }

    running = normalizeCurrencyAmount(running + net, currency);

    if (normalizedCategory && tx.category !== normalizedCategory) {
      continue;
    }
    if (normalizedSearch) {
      const acc = accountMap.get(tx.accountId);
      const haystack = `${tx.category} ${tx.description} ${acc?.name ?? ''} ${tx.transactionDate}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        continue;
      }
    }

    const acc = accountMap.get(tx.accountId)!;
    totalIncome = normalizeCurrencyAmount(totalIncome + income, currency);
    totalExpense = normalizeCurrencyAmount(totalExpense + expense, currency);
    rows.push({
      ...tx,
      incomeAmount: income,
      expenseAmount: expense,
      accountName: acc.name,
      accountType: acc.accountType,
      netAmount: net,
      runningBalance: running,
    });
  }

  return {
    rows,
    openingBalance: periodOpening,
    totalIncome,
    totalExpense,
    netChange: normalizeCurrencyAmount(totalIncome - totalExpense, currency),
    closingBalance: running,
  };
}

/**
 * Summarizes bank vs. cash balances for each supported currency.
 */
export function computeBalanceSummaries(
  accounts: FinanceAccount[],
  transactions: FinanceTransaction[]
): Record<CurrencyCode, FinanceBalanceSummary> {
  const result = {} as Record<CurrencyCode, FinanceBalanceSummary>;

  for (const currency of SUPPORTED_CURRENCIES) {
    const currencyAccounts = accounts.filter((acc) => acc.currency === currency);
    const accountTypeById = new Map<string, FinanceAccountType>(
      currencyAccounts.map((acc) => [acc.id, acc.accountType])
    );

    let bankBalance = 0;
    let cashBalance = 0;
    for (const acc of currencyAccounts) {
      const opening = normalizeCurrencyAmount(acc.openingBalance, currency);
      if (acc.accountType === 'bank') {
        bankBalance = normalizeCurrencyAmount(bankBalance + opening, currency);
      } else {
        cashBalance = normalizeCurrencyAmount(cashBalance + opening, currency);
      }
    }

    let totalIncome = 0;
    let totalExpense = 0;
    for (const tx of transactions) {
      if (tx.currency !== currency) continue;
      const type = accountTypeById.get(tx.accountId);
      if (!type) continue;
      const income = normalizeCurrencyAmount(tx.incomeAmount, currency);
      const expense = normalizeCurrencyAmount(tx.expenseAmount, currency);
      const net = normalizeCurrencyAmount(income - expense, currency);
      totalIncome = normalizeCurrencyAmount(totalIncome + income, currency);
      totalExpense = normalizeCurrencyAmount(totalExpense + expense, currency);
      if (type === 'bank') {
        bankBalance = normalizeCurrencyAmount(bankBalance + net, currency);
      } else {
        cashBalance = normalizeCurrencyAmount(cashBalance + net, currency);
      }
    }

    result[currency] = {
      currency,
      bankBalance,
      cashBalance,
      totalBalance: normalizeCurrencyAmount(bankBalance + cashBalance, currency),
      totalIncome,
      totalExpense,
    };
  }

  return result;
}

function getIsoWeekInfo(dateStr: string): { year: number; week: number; startDate: string; endDate: string } {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  const day = date.getUTCDay() || 7; // Mon=1..Sun=7
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - (day - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const week = Math.floor((monday.getTime() - week1Monday.getTime()) / (7 * 86_400_000)) + 1;

  return {
    year: isoYear,
    week,
    startDate: monday.toISOString().slice(0, 10),
    endDate: sunday.toISOString().slice(0, 10),
  };
}

function getPeriodBucketMeta(
  dateStr: string,
  period: FinanceSettlementPeriod
): { key: string; label: string; startDate: string; endDate: string } {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));

  if (period === 'weekly') {
    const info = getIsoWeekInfo(dateStr);
    const weekStr = String(info.week).padStart(2, '0');
    return {
      key: `${info.year}-W${weekStr}`,
      label: `${info.year}-W${weekStr} (${info.startDate} ~ ${info.endDate})`,
      startDate: info.startDate,
      endDate: info.endDate,
    };
  }

  if (period === 'monthly') {
    const monthStr = String(month).padStart(2, '0');
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      key: `${year}-${monthStr}`,
      label: `${year}-${monthStr}`,
      startDate: `${year}-${monthStr}-01`,
      endDate: `${year}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  if (period === 'quarterly') {
    const quarter = Math.floor((month - 1) / 3) + 1;
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
    return {
      key: `${year}-Q${quarter}`,
      label: `${year} Q${quarter}`,
      startDate: `${year}-${String(startMonth).padStart(2, '0')}-01`,
      endDate: `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  return {
    key: `${year}`,
    label: `${year}`,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  };
}

/**
 * Generates weekly, monthly, quarterly, or annual settlement buckets for a currency,
 * tracking opening/closing balances and separate bank/cash closing balances.
 */
export function buildFinanceSettlement(
  accounts: FinanceAccount[],
  transactions: FinanceTransaction[],
  currency: CurrencyCode,
  period: FinanceSettlementPeriod,
  yearFilter?: number
): FinanceSettlementBucket[] {
  const currencyAccounts = accounts.filter((acc) => acc.currency === currency);
  const accountTypeById = new Map<string, FinanceAccountType>(
    currencyAccounts.map((acc) => [acc.id, acc.accountType])
  );

  let bankRunning = 0;
  let cashRunning = 0;
  for (const acc of currencyAccounts) {
    const opening = normalizeCurrencyAmount(acc.openingBalance, currency);
    if (acc.accountType === 'bank') {
      bankRunning = normalizeCurrencyAmount(bankRunning + opening, currency);
    } else {
      cashRunning = normalizeCurrencyAmount(cashRunning + opening, currency);
    }
  }

  const sorted = transactions
    .filter((tx) => tx.currency === currency && accountTypeById.has(tx.accountId))
    .slice()
    .sort(compareTransactionsChronologically);

  const buckets = new Map<
    string,
    {
      meta: { key: string; label: string; startDate: string; endDate: string };
      openingBalance: number;
      totalIncome: number;
      totalExpense: number;
      transactionCount: number;
      bankClosingBalance: number;
      cashClosingBalance: number;
      categories: Map<string, FinanceCategoryAggregate>;
    }
  >();

  for (const tx of sorted) {
    const type = accountTypeById.get(tx.accountId)!;
    const income = normalizeCurrencyAmount(tx.incomeAmount, currency);
    const expense = normalizeCurrencyAmount(tx.expenseAmount, currency);
    const net = normalizeCurrencyAmount(income - expense, currency);
    const txYear = Number(tx.transactionDate.slice(0, 4));

    const prevTotal = normalizeCurrencyAmount(bankRunning + cashRunning, currency);
    if (type === 'bank') {
      bankRunning = normalizeCurrencyAmount(bankRunning + net, currency);
    } else {
      cashRunning = normalizeCurrencyAmount(cashRunning + net, currency);
    }

    if (yearFilter && txYear !== yearFilter) {
      continue;
    }

    const meta = getPeriodBucketMeta(tx.transactionDate, period);
    let bucket = buckets.get(meta.key);
    if (!bucket) {
      bucket = {
        meta,
        openingBalance: prevTotal,
        totalIncome: 0,
        totalExpense: 0,
        transactionCount: 0,
        bankClosingBalance: bankRunning,
        cashClosingBalance: cashRunning,
        categories: new Map(),
      };
      buckets.set(meta.key, bucket);
    }

    bucket.totalIncome = normalizeCurrencyAmount(bucket.totalIncome + income, currency);
    bucket.totalExpense = normalizeCurrencyAmount(bucket.totalExpense + expense, currency);
    bucket.transactionCount += 1;
    bucket.bankClosingBalance = bankRunning;
    bucket.cashClosingBalance = cashRunning;

    const catKey = tx.category || '기타';
    const existingCat = bucket.categories.get(catKey) ?? {
      category: catKey,
      income: 0,
      expense: 0,
      net: 0,
    };
    existingCat.income = normalizeCurrencyAmount(existingCat.income + income, currency);
    existingCat.expense = normalizeCurrencyAmount(existingCat.expense + expense, currency);
    existingCat.net = normalizeCurrencyAmount(existingCat.income - existingCat.expense, currency);
    bucket.categories.set(catKey, existingCat);
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.meta.key.localeCompare(a.meta.key))
    .map((bucket) => {
      const netChange = normalizeCurrencyAmount(bucket.totalIncome - bucket.totalExpense, currency);
      const closingBalance = normalizeCurrencyAmount(
        bucket.bankClosingBalance + bucket.cashClosingBalance,
        currency
      );
      return {
        key: bucket.meta.key,
        label: bucket.meta.label,
        startDate: bucket.meta.startDate,
        endDate: bucket.meta.endDate,
        openingBalance: bucket.openingBalance,
        totalIncome: bucket.totalIncome,
        totalExpense: bucket.totalExpense,
        netChange,
        closingBalance,
        bankClosingBalance: bucket.bankClosingBalance,
        cashClosingBalance: bucket.cashClosingBalance,
        transactionCount: bucket.transactionCount,
        byCategory: Array.from(bucket.categories.values()).sort(
          (a, b) => Math.abs(b.net) - Math.abs(a.net)
        ),
      };
    });
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportFinanceLedgerCsv(rows: FinanceLedgerRow[]): string {
  const headers = [
    'Date',
    'Account',
    'AccountType',
    'Currency',
    'Category',
    'Description',
    'Income',
    'Expense',
    'Net',
    'Balance',
  ];
  const lines = [
    headers.join(','),
    ...rows.map((row) =>
      [
        row.transactionDate,
        row.accountName,
        row.accountType,
        row.currency,
        row.category,
        row.description,
        row.incomeAmount,
        row.expenseAmount,
        row.netAmount,
        row.runningBalance,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
