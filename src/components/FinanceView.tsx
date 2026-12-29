import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Download,
  Landmark,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import { localDb } from '../lib/localDb';
import type {
  AuthUser,
  CurrencyCode,
  FinanceAccount,
  FinanceAccountType,
  FinanceSettlementPeriod,
  FinanceTransaction,
  GroupMembership,
  Locale,
  MemberGroup,
} from '../types';
import {
  buildFinanceLedger,
  buildFinanceSettlement,
  computeBalanceSummaries,
  CURRENCY_META,
  DEFAULT_FINANCE_CATEGORIES,
  exportFinanceLedgerCsv,
  formatCurrencyAmount,
  SUPPORTED_CURRENCIES,
} from '../utils/finance';
import { Badge, Button, Input, Modal, PageHeader, SectionCard, Select } from './ui';

interface FinanceViewProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
}

type FinanceSubTab = 'ledger' | 'settlement' | 'accounts';

interface TxFormState {
  accountId: string;
  transactionDate: string;
  category: string;
  description: string;
  incomeAmount: string;
  expenseAmount: string;
}

interface AccountFormState {
  name: string;
  accountType: FinanceAccountType;
  currency: CurrencyCode;
  groupCode: string;
  openingBalance: string;
}

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export const FinanceView: React.FC<FinanceViewProps> = ({
  t,
  locale,
  currentUser,
  groups,
  groupMemberships,
}) => {
  const f = t.finance;
  const [subTab, setSubTab] = useState<FinanceSubTab>('ledger');
  const [currency, setCurrency] = useState<CurrencyCode>('KRW');
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Ledger filters
  const [accountTypeFilter, setAccountTypeFilter] = useState<'all' | FinanceAccountType>('all');
  const [accountIdFilter, setAccountIdFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');

  // Settlement controls
  const [settlementPeriod, setSettlementPeriod] = useState<FinanceSettlementPeriod>('monthly');
  const [settlementYear, setSettlementYear] = useState<string>('all');

  // Modals
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinanceTransaction | null>(null);
  const [txForm, setTxForm] = useState<TxFormState>({
    accountId: '',
    transactionDate: todayDateStr(),
    category: '회비',
    description: '',
    incomeAmount: '',
    expenseAmount: '',
  });
  const [savingTx, setSavingTx] = useState(false);

  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<FinanceAccount | null>(null);
  const [accForm, setAccForm] = useState<AccountFormState>({
    name: '',
    accountType: 'bank',
    currency: 'KRW',
    groupCode: '',
    openingBalance: '0',
  });
  const [savingAcc, setSavingAcc] = useState(false);

  const manageableGroupCodes = useMemo(() => {
    if (currentUser.role === 'admin') return new Set(groups.map((g) => g.code));
    return new Set(
      groupMemberships
        .filter((m) => m.groupRole === 'group_admin')
        .map((m) => m.groupCode)
    );
  }, [currentUser.role, groups, groupMemberships]);

  const canManageScope = useCallback(
    (groupCode: string | null) => {
      if (currentUser.role === 'admin') return true;
      return Boolean(groupCode && manageableGroupCodes.has(groupCode));
    },
    [currentUser.role, manageableGroupCodes]
  );

  const canManageAny = currentUser.role === 'admin' || manageableGroupCodes.size > 0;

  const loadFinance = useCallback(async () => {
    setError(null);
    try {
      const [cachedAccounts, cachedTx] = await Promise.all([
        localDb.getFinanceAccounts(),
        localDb.getFinanceTransactions(),
      ]);
      if (cachedAccounts.length > 0 || cachedTx.length > 0) {
        setAccounts(cachedAccounts);
        setTransactions(cachedTx);
      }
      const res = await apiClient.getFinanceLedger();
      setAccounts(res.accounts);
      setTransactions(res.transactions);
      await Promise.all([
        localDb.saveFinanceAccounts(res.accounts),
        localDb.saveFinanceTransactions(res.transactions),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load finance data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  // Reset account filter when switching currency
  useEffect(() => {
    setAccountIdFilter('all');
  }, [currency]);

  const currencyAccounts = useMemo(
    () => accounts.filter((acc) => acc.currency === currency),
    [accounts, currency]
  );

  const manageableCurrencyAccounts = useMemo(
    () => currencyAccounts.filter((acc) => canManageScope(acc.groupCode)),
    [currencyAccounts, canManageScope]
  );

  const summaries = useMemo(
    () => computeBalanceSummaries(accounts, transactions),
    [accounts, transactions]
  );

  const currentSummary = summaries[currency];

  const ledger = useMemo(
    () =>
      buildFinanceLedger(accounts, transactions, {
        currency,
        accountType: accountTypeFilter,
        accountId: accountIdFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        category: categoryFilter || undefined,
        search,
      }),
    [accounts, transactions, currency, accountTypeFilter, accountIdFilter, fromDate, toDate, categoryFilter, search]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_FINANCE_CATEGORIES);
    for (const tx of transactions) {
      if (tx.category) set.add(tx.category);
    }
    return Array.from(set);
  }, [transactions]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const tx of transactions) {
      if (tx.currency === currency) {
        const y = Number(tx.transactionDate.slice(0, 4));
        if (Number.isFinite(y)) years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions, currency]);

  const settlementBuckets = useMemo(
    () =>
      buildFinanceSettlement(
        accounts,
        transactions,
        currency,
        settlementPeriod,
        settlementYear === 'all' ? undefined : Number(settlementYear)
      ),
    [accounts, transactions, currency, settlementPeriod, settlementYear]
  );

  const accountBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of accounts) {
      map.set(acc.id, acc.openingBalance);
    }
    for (const tx of transactions) {
      const prev = map.get(tx.accountId);
      if (prev !== undefined) {
        map.set(tx.accountId, prev + tx.incomeAmount - tx.expenseAmount);
      }
    }
    return map;
  }, [accounts, transactions]);

  const openCreateTx = () => {
    const defaultAcc = manageableCurrencyAccounts[0] ?? currencyAccounts[0];
    setEditingTx(null);
    setTxForm({
      accountId: defaultAcc?.id ?? '',
      transactionDate: todayDateStr(),
      category: '회비',
      description: '',
      incomeAmount: '',
      expenseAmount: '',
    });
    setTxModalOpen(true);
  };

  const openEditTx = (tx: FinanceTransaction) => {
    setEditingTx(tx);
    setTxForm({
      accountId: tx.accountId,
      transactionDate: tx.transactionDate,
      category: tx.category,
      description: tx.description,
      incomeAmount: tx.incomeAmount > 0 ? String(tx.incomeAmount) : '',
      expenseAmount: tx.expenseAmount > 0 ? String(tx.expenseAmount) : '',
    });
    setTxModalOpen(true);
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingTx(true);
    try {
      const payload = {
        accountId: txForm.accountId,
        transactionDate: txForm.transactionDate,
        category: txForm.category.trim(),
        description: txForm.description.trim(),
        incomeAmount: Number(txForm.incomeAmount || 0),
        expenseAmount: Number(txForm.expenseAmount || 0),
      };
      if (editingTx) {
        const res = await apiClient.updateFinanceTransaction(editingTx.id, payload);
        const next = transactions.map((item) => (item.id === editingTx.id ? res.transaction : item));
        setTransactions(next);
        await localDb.saveFinanceTransactions(next);
      } else {
        const res = await apiClient.createFinanceTransaction(payload);
        const next = [...transactions, res.transaction];
        setTransactions(next);
        await localDb.saveFinanceTransactions(next);
      }
      setTxModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSavingTx(false);
    }
  };

  const handleDeleteTx = async (tx: FinanceTransaction) => {
    if (!window.confirm(f.confirmDeleteTx)) return;
    setError(null);
    try {
      await apiClient.deleteFinanceTransaction(tx.id);
      const next = transactions.filter((item) => item.id !== tx.id);
      setTransactions(next);
      await localDb.saveFinanceTransactions(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction.');
    }
  };

  const openCreateAcc = () => {
    const defaultGroup = currentUser.role === 'admin' ? '' : Array.from(manageableGroupCodes)[0] ?? '';
    setEditingAcc(null);
    setAccForm({
      name: '',
      accountType: 'bank',
      currency,
      groupCode: defaultGroup,
      openingBalance: '0',
    });
    setAccModalOpen(true);
  };

  const openEditAcc = (acc: FinanceAccount) => {
    setEditingAcc(acc);
    setAccForm({
      name: acc.name,
      accountType: acc.accountType,
      currency: acc.currency,
      groupCode: acc.groupCode ?? '',
      openingBalance: String(acc.openingBalance),
    });
    setAccModalOpen(true);
  };

  const handleSaveAcc = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingAcc(true);
    try {
      if (editingAcc) {
        const res = await apiClient.updateFinanceAccount(editingAcc.id, {
          name: accForm.name.trim(),
          accountType: accForm.accountType,
          openingBalance: Number(accForm.openingBalance || 0),
        });
        const next = accounts.map((a) => (a.id === editingAcc.id ? res.account : a));
        setAccounts(next);
        await localDb.saveFinanceAccounts(next);
      } else {
        const res = await apiClient.createFinanceAccount({
          name: accForm.name.trim(),
          accountType: accForm.accountType,
          currency: accForm.currency,
          groupCode: accForm.groupCode || null,
          openingBalance: Number(accForm.openingBalance || 0),
        });
        const next = [...accounts, res.account];
        setAccounts(next);
        await localDb.saveFinanceAccounts(next);
      }
      setAccModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save account.');
    } finally {
      setSavingAcc(false);
    }
  };

  const handleDeleteAcc = async (acc: FinanceAccount) => {
    if (!window.confirm(f.confirmDeleteAcc)) return;
    setError(null);
    try {
      await apiClient.deleteFinanceAccount(acc.id);
      const next = accounts.filter((a) => a.id !== acc.id);
      setAccounts(next);
      await localDb.saveFinanceAccounts(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account.');
    }
  };

  const handleExportCsv = () => {
    const csv = exportFinanceLedgerCsv(ledger.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kcn-finance-${currency.toLowerCase()}-${todayDateStr()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const stepAmount = CURRENCY_META[currency].decimals > 0 ? '0.01' : '1';

  return (
    <div className="space-y-6">
      <PageHeader
        title={f.title}
        subtitle={f.subtitle}
        badge={<Badge variant="accent">{currency}</Badge>}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {subTab === 'ledger' && (
              <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={ledger.rows.length === 0}>
                <Download className="w-4 h-4" aria-hidden="true" />
                {f.exportCsvBtn}
              </Button>
            )}
            {subTab === 'settlement' && (
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="w-4 h-4" aria-hidden="true" />
                {f.printReportBtn}
              </Button>
            )}
            {canManageAny && subTab === 'accounts' && (
              <Button variant="primary" size="sm" onClick={openCreateAcc}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                {f.addAccountBtn}
              </Button>
            )}
            {canManageAny && subTab !== 'accounts' && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateTx}
                disabled={manageableCurrencyAccounts.length === 0}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {f.addTransactionBtn}
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--kcn-danger)]/40 bg-[var(--kcn-danger)]/10 px-4 py-3 text-sm text-[var(--kcn-danger)]"
        >
          {error}
        </div>
      )}

      {!canManageAny && (
        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-4 py-2.5 text-xs text-[var(--kcn-text-muted)]">
          {f.readOnlyNotice}
        </div>
      )}

      {/* Currency Selector & Sub-tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1">
          {SUPPORTED_CURRENCIES.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setCurrency(code)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${
                currency === code
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {CURRENCY_META[code].label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1">
          {(
            [
              { id: 'ledger', label: f.tabLedger },
              { id: 'settlement', label: f.tabSettlement },
              { id: 'accounts', label: f.tabAccounts },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bank vs Cash Separate Balance Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--kcn-text-muted)]">
            <span>{f.bankBalance}</span>
            <Landmark className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-[var(--kcn-text)]">
            {formatCurrencyAmount(currentSummary.bankBalance, currency, locale)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--kcn-text-muted)]">
            <span>{f.cashBalance}</span>
            <Banknote className="w-4 h-4 text-[var(--kcn-ok)]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-[var(--kcn-text)]">
            {formatCurrencyAmount(currentSummary.cashBalance, currency, locale)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--kcn-accent)]/40 bg-[var(--kcn-accent-soft)] p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--kcn-accent)]">
            <span>{f.totalBalance}</span>
            <Wallet className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-[var(--kcn-text)]">
            {formatCurrencyAmount(currentSummary.totalBalance, currency, locale)}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
          <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">
            {f.totalIncome} / {f.totalExpense}
          </div>
          <div className="mt-2 space-y-0.5 font-mono text-sm font-semibold tabular-nums">
            <div className="text-[var(--kcn-ok)]">
              +{formatCurrencyAmount(currentSummary.totalIncome, currency, locale)}
            </div>
            <div className="text-[var(--kcn-danger)]">
              -{formatCurrencyAmount(currentSummary.totalExpense, currency, locale)}
            </div>
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: LEDGER */}
      {subTab === 'ledger' && (
        <SectionCard>
          <div className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Select
              label={f.colAccount}
              value={accountTypeFilter}
              onChange={(e) => setAccountTypeFilter(e.target.value as 'all' | FinanceAccountType)}
              options={[
                { value: 'all', label: f.allAccounts },
                { value: 'bank', label: f.bankOnly },
                { value: 'cash', label: f.cashOnly },
              ]}
            />
            <Select
              label={f.fieldAccount}
              value={accountIdFilter}
              onChange={(e) => setAccountIdFilter(e.target.value)}
              options={[
                { value: 'all', label: f.allAccounts },
                ...currencyAccounts.map((acc) => ({
                  value: acc.id,
                  label: `${acc.name} (${acc.accountType === 'bank' ? f.accountTypeBank : f.accountTypeCash})`,
                })),
              ]}
            />
            <Select
              label={f.filterCategory}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={[
                { value: '', label: f.allCategories },
                ...availableCategories.map((cat) => ({ value: cat, label: cat })),
              ]}
            />
            <Input
              label={f.filterFrom}
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <Input
              label={f.filterTo}
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
            <Input
              label={f.colDescription}
              type="search"
              placeholder={f.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">{f.colDate}</th>
                  <th className="px-4 py-3 whitespace-nowrap">{f.colAccount}</th>
                  <th className="px-4 py-3 whitespace-nowrap">{f.colCategory}</th>
                  <th className="px-4 py-3">{f.colDescription}</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">{f.colIncome}</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">{f.colExpense}</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">{f.colNet}</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">{f.colBalance}</th>
                  {canManageAny && <th className="px-4 py-3 text-right whitespace-nowrap">{f.colActions}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--kcn-border)]">
                {loading ? (
                  <tr>
                    <td colSpan={canManageAny ? 9 : 8} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                      {t.common.loading}
                    </td>
                  </tr>
                ) : ledger.rows.length === 0 ? (
                  <tr>
                    <td colSpan={canManageAny ? 9 : 8} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                      {f.emptyLedger}
                    </td>
                  </tr>
                ) : (
                  ledger.rows.map((row) => {
                    const rowEditable = canManageScope(row.groupCode);
                    return (
                      <tr key={row.id} className="hover:bg-[var(--kcn-surface-alt)]/50 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {row.transactionDate}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <Badge variant={row.accountType === 'bank' ? 'accent' : 'ok'}>
                              {row.accountType === 'bank' ? f.accountTypeBank : f.accountTypeCash}
                            </Badge>
                            <span className="text-xs text-[var(--kcn-text-muted)]">{row.accountName}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap font-medium">{row.category}</td>
                        <td className="px-4 py-3 min-w-[180px] text-[var(--kcn-text-muted)]">
                          {row.description || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--kcn-ok)]">
                          {row.incomeAmount > 0 ? formatCurrencyAmount(row.incomeAmount, currency, locale) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--kcn-danger)]">
                          {row.expenseAmount > 0 ? formatCurrencyAmount(row.expenseAmount, currency, locale) : '—'}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap font-medium ${
                            row.netAmount >= 0 ? 'text-[var(--kcn-ok)]' : 'text-[var(--kcn-danger)]'
                          }`}
                        >
                          {row.netAmount > 0 ? '+' : ''}
                          {formatCurrencyAmount(row.netAmount, currency, locale)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold">
                          {formatCurrencyAmount(row.runningBalance, currency, locale)}
                        </td>
                        {canManageAny && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {rowEditable && (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={f.editBtn}
                                  onClick={() => openEditTx(row)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={f.deleteBtn}
                                  onClick={() => void handleDeleteTx(row)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="bg-[var(--kcn-surface-alt)]/70 font-semibold border-t border-[var(--kcn-border-strong)]">
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-xs text-[var(--kcn-text-muted)]">
                    {f.openingBalance}:{' '}
                    <span className="font-mono tabular-nums text-[var(--kcn-text)]">
                      {formatCurrencyAmount(ledger.openingBalance, currency, locale)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--kcn-ok)]">
                    {formatCurrencyAmount(ledger.totalIncome, currency, locale)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--kcn-danger)]">
                    {formatCurrencyAmount(ledger.totalExpense, currency, locale)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums ${
                      ledger.netChange >= 0 ? 'text-[var(--kcn-ok)]' : 'text-[var(--kcn-danger)]'
                    }`}
                  >
                    {ledger.netChange > 0 ? '+' : ''}
                    {formatCurrencyAmount(ledger.netChange, currency, locale)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCurrencyAmount(ledger.closingBalance, currency, locale)}
                  </td>
                  {canManageAny && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </SectionCard>
      )}

      {/* SUB-TAB 2: SETTLEMENT REPORTS (Weekly / Monthly / Quarterly / Annual) */}
      {subTab === 'settlement' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 kcn-print-hidden">
            <div className="inline-flex flex-wrap rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1 gap-1">
              {(
                [
                  { id: 'weekly', label: f.periodWeekly },
                  { id: 'monthly', label: f.periodMonthly },
                  { id: 'quarterly', label: f.periodQuarterly },
                  { id: 'annual', label: f.periodAnnual },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSettlementPeriod(p.id)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                    settlementPeriod === p.id
                      ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                      : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="w-40">
              <Select
                aria-label={f.yearAll}
                value={settlementYear}
                onChange={(e) => setSettlementYear(e.target.value)}
                options={[
                  { value: 'all', label: f.yearAll },
                  ...availableYears.map((y) => ({ value: String(y), label: String(y) })),
                ]}
              />
            </div>
          </div>

          <SectionCard className="kcn-printable-doc">
            <div className="p-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">
                  {f.tabSettlement} · {CURRENCY_META[currency].label}
                </h2>
                <p className="text-xs text-[var(--kcn-text-muted)] mt-0.5">
                  {settlementPeriod === 'weekly'
                    ? f.periodWeekly
                    : settlementPeriod === 'monthly'
                      ? f.periodMonthly
                      : settlementPeriod === 'quarterly'
                        ? f.periodQuarterly
                        : f.periodAnnual}
                </p>
              </div>
              <Badge variant="accent">{settlementBuckets.length}</Badge>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">{f.periodCol}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.txCount}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.openingBalance}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.totalIncome}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.totalExpense}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.netChange}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.bankBalance}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.cashBalance}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{f.closingBalance}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kcn-border)]">
                  {settlementBuckets.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                        {f.emptySettlement}
                      </td>
                    </tr>
                  ) : (
                    settlementBuckets.map((bucket) => (
                      <React.Fragment key={bucket.key}>
                        <tr className="hover:bg-[var(--kcn-surface-alt)]/40">
                          <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap">
                            {bucket.label}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[var(--kcn-text-muted)]">
                            {bucket.transactionCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCurrencyAmount(bucket.openingBalance, currency, locale)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--kcn-ok)]">
                            {formatCurrencyAmount(bucket.totalIncome, currency, locale)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[var(--kcn-danger)]">
                            {formatCurrencyAmount(bucket.totalExpense, currency, locale)}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                              bucket.netChange >= 0 ? 'text-[var(--kcn-ok)]' : 'text-[var(--kcn-danger)]'
                            }`}
                          >
                            {bucket.netChange > 0 ? '+' : ''}
                            {formatCurrencyAmount(bucket.netChange, currency, locale)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-xs">
                            {formatCurrencyAmount(bucket.bankClosingBalance, currency, locale)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-xs">
                            {formatCurrencyAmount(bucket.cashClosingBalance, currency, locale)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap font-bold">
                            {formatCurrencyAmount(bucket.closingBalance, currency, locale)}
                          </td>
                        </tr>
                        {bucket.byCategory.length > 0 && (
                          <tr className="bg-[var(--kcn-surface-alt)]/30">
                            <td colSpan={9} className="px-4 py-2.5">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-semibold text-[var(--kcn-text-muted)]">
                                  {f.categoryBreakdown}:
                                </span>
                                {bucket.byCategory.map((cat) => (
                                  <span
                                    key={cat.category}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2 py-0.5"
                                  >
                                    <span className="font-medium">{cat.category}</span>
                                    <span
                                      className={`font-mono tabular-nums ${
                                        cat.net >= 0 ? 'text-[var(--kcn-ok)]' : 'text-[var(--kcn-danger)]'
                                      }`}
                                    >
                                      {cat.net > 0 ? '+' : ''}
                                      {formatCurrencyAmount(cat.net, currency, locale)}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* SUB-TAB 3: BANK & CASH ACCOUNTS */}
      {subTab === 'accounts' && (
        <SectionCard>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                <tr>
                  <th className="px-4 py-3">{f.fieldAccountName}</th>
                  <th className="px-4 py-3">{f.fieldAccountType}</th>
                  <th className="px-4 py-3">{f.fieldGroupScope}</th>
                  <th className="px-4 py-3 text-right">{f.openingBalance}</th>
                  <th className="px-4 py-3 text-right">{f.colBalance}</th>
                  {canManageAny && <th className="px-4 py-3 text-right">{f.colActions}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--kcn-border)]">
                {currencyAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={canManageAny ? 6 : 5} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                      {f.emptyAccounts}
                    </td>
                  </tr>
                ) : (
                  currencyAccounts.map((acc) => {
                    const editable = canManageScope(acc.groupCode);
                    const bal = accountBalances.get(acc.id) ?? acc.openingBalance;
                    return (
                      <tr key={acc.id} className="hover:bg-[var(--kcn-surface-alt)]/50">
                        <td className="px-4 py-3 font-medium">{acc.name}</td>
                        <td className="px-4 py-3">
                          <Badge variant={acc.accountType === 'bank' ? 'accent' : 'ok'}>
                            {acc.accountType === 'bank' ? f.accountTypeBank : f.accountTypeCash}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--kcn-text-muted)]">
                          {acc.groupCode ?? f.scopeOrg}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatCurrencyAmount(acc.openingBalance, acc.currency, locale)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                          {formatCurrencyAmount(bal, acc.currency, locale)}
                        </td>
                        {canManageAny && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {editable && (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={f.editBtn}
                                  onClick={() => openEditAcc(acc)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={f.deleteBtn}
                                  onClick={() => void handleDeleteAcc(acc)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Transaction Create / Edit Modal */}
      <Modal
        isOpen={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        title={editingTx ? f.modalTxEdit : f.modalTxCreate}
        size="md"
      >
        <form onSubmit={handleSaveTx} className="space-y-4">
          <Select
            label={f.fieldAccount}
            required
            value={txForm.accountId}
            onChange={(e) => setTxForm((prev) => ({ ...prev, accountId: e.target.value }))}
            options={manageableCurrencyAccounts.map((acc) => ({
              value: acc.id,
              label: `${acc.name} (${acc.accountType === 'bank' ? f.accountTypeBank : f.accountTypeCash} · ${acc.currency})`,
            }))}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={f.fieldDate}
              type="date"
              required
              value={txForm.transactionDate}
              onChange={(e) => setTxForm((prev) => ({ ...prev, transactionDate: e.target.value }))}
            />
            <div>
              <Input
                label={f.fieldCategory}
                list="kcn-finance-categories"
                required
                value={txForm.category}
                onChange={(e) => setTxForm((prev) => ({ ...prev, category: e.target.value }))}
              />
              <datalist id="kcn-finance-categories">
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
          </div>
          <Input
            label={f.fieldDescription}
            value={txForm.description}
            onChange={(e) => setTxForm((prev) => ({ ...prev, description: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={`${f.fieldIncome} (${currency})`}
              type="number"
              min="0"
              step={stepAmount}
              placeholder="0"
              value={txForm.incomeAmount}
              onChange={(e) => setTxForm((prev) => ({ ...prev, incomeAmount: e.target.value }))}
            />
            <Input
              label={`${f.fieldExpense} (${currency})`}
              type="number"
              min="0"
              step={stepAmount}
              placeholder="0"
              value={txForm.expenseAmount}
              onChange={(e) => setTxForm((prev) => ({ ...prev, expenseAmount: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setTxModalOpen(false)}>
              {f.cancelBtn}
            </Button>
            <Button type="submit" loading={savingTx}>
              {f.saveBtn}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Account Create / Edit Modal */}
      <Modal
        isOpen={accModalOpen}
        onClose={() => setAccModalOpen(false)}
        title={editingAcc ? f.modalAccEdit : f.modalAccCreate}
        size="md"
      >
        <form onSubmit={handleSaveAcc} className="space-y-4">
          <Input
            label={f.fieldAccountName}
            required
            value={accForm.name}
            onChange={(e) => setAccForm((prev) => ({ ...prev, name: e.target.value }))}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={f.fieldAccountType}
              value={accForm.accountType}
              onChange={(e) =>
                setAccForm((prev) => ({ ...prev, accountType: e.target.value as FinanceAccountType }))
              }
              options={[
                { value: 'bank', label: f.accountTypeBank },
                { value: 'cash', label: f.accountTypeCash },
              ]}
            />
            <Select
              label={f.currencyLabel}
              disabled={Boolean(editingAcc)}
              value={accForm.currency}
              onChange={(e) =>
                setAccForm((prev) => ({ ...prev, currency: e.target.value as CurrencyCode }))
              }
              options={SUPPORTED_CURRENCIES.map((code) => ({
                value: code,
                label: CURRENCY_META[code].label,
              }))}
            />
          </div>
          {!editingAcc && (
            <Select
              label={f.fieldGroupScope}
              value={accForm.groupCode}
              onChange={(e) => setAccForm((prev) => ({ ...prev, groupCode: e.target.value }))}
              options={[
                ...(currentUser.role === 'admin' ? [{ value: '', label: f.scopeOrg }] : []),
                ...groups
                  .filter((g) => currentUser.role === 'admin' || manageableGroupCodes.has(g.code))
                  .map((g) => ({ value: g.code, label: `${g.name} (${g.code})` })),
              ]}
            />
          )}
          <Input
            label={`${f.fieldOpeningBalance} (${accForm.currency})`}
            type="number"
            step={CURRENCY_META[accForm.currency].decimals > 0 ? '0.01' : '1'}
            value={accForm.openingBalance}
            onChange={(e) => setAccForm((prev) => ({ ...prev, openingBalance: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAccModalOpen(false)}>
              {f.cancelBtn}
            </Button>
            <Button type="submit" loading={savingAcc}>
              {f.saveBtn}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
