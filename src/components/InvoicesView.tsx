import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Pencil,
  Plus,
  Printer,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import { localDb } from '../lib/localDb';
import type {
  AuthUser,
  CurrencyCode,
  DesignLibrary,
  DocumentDesign,
  DocumentLayoutPreset,
  FinanceAccount,
  GroupMembership,
  Invoice,
  InvoiceStatus,
  Locale,
  Member,
  MemberGroup,
} from '../types';
import { NO_SECTION_PRESET_ID } from '../utils/designAssets';
import { CURRENCY_META, formatCurrencyAmount, SUPPORTED_CURRENCIES } from '../utils/finance';
import { computeInvoiceTotals, resolveEffectiveInvoiceStatus } from '../utils/invoice';
import { InvoicePaper } from './InvoicePaper';
import { Badge, Button, Input, Modal, PageHeader, SectionCard, Select } from './ui';

interface InvoicesViewProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  sharedDesignLibrary: DesignLibrary;
  designLibraries: Record<string, DesignLibrary>;
}

type ViewMode = 'list' | 'editor' | 'preview';

interface LineItemDraft {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

interface InvoiceFormState {
  id?: string;
  invoiceNumber: string;
  groupCode: string;
  memberId: string;
  currency: CurrencyCode;
  issueDate: string;
  dueDate: string;
  lineItems: LineItemDraft[];
  discountAmount: string;
  taxRate: string;
  paymentInstructions: string;
  notes: string;
  design: DocumentDesign;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  t,
  locale,
  currentUser,
  members,
  groups,
  groupMemberships,
  sharedDesignLibrary,
  designLibraries,
}) => {
  const inv = t.invoices;
  const [mode, setMode] = useState<ViewMode>('list');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [financeAccounts, setFinanceAccounts] = useState<FinanceAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [currencyFilter, setCurrencyFilter] = useState<'all' | CurrencyCode>('all');
  const [search, setSearch] = useState('');

  // Selected invoice for preview or paid modal
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [paidModalInvoice, setPaidModalInvoice] = useState<Invoice | null>(null);
  const [recordToFinance, setRecordToFinance] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState('');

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

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const resolveLibrary = useCallback(
    (groupCode: string): DesignLibrary => {
      if (groupCode && designLibraries[groupCode]) {
        const scoped = designLibraries[groupCode];
        return {
          groupCode,
          headerPresets: [...scoped.headerPresets, ...sharedDesignLibrary.headerPresets],
          footerPresets: [...scoped.footerPresets, ...sharedDesignLibrary.footerPresets],
          assets: [...scoped.assets, ...sharedDesignLibrary.assets],
          defaultDesign: scoped.defaultDesign ?? sharedDesignLibrary.defaultDesign,
        };
      }
      return sharedDesignLibrary;
    },
    [designLibraries, sharedDesignLibrary]
  );

  const [form, setForm] = useState<InvoiceFormState>(() => ({
    invoiceNumber: '',
    groupCode: '',
    memberId: activeMembers[0]?.id ?? '',
    currency: 'KRW',
    issueDate: todayStr(),
    dueDate: addDaysStr(14),
    lineItems: [{ id: 'li-1', description: '', quantity: '1', unitPrice: '' }],
    discountAmount: '0',
    taxRate: '0',
    paymentInstructions: '',
    notes: '',
    design: { ...sharedDesignLibrary.defaultDesign },
  }));

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const cached = await localDb.getInvoices();
      if (cached.length > 0) setInvoices(cached);
      const [invRes, finRes] = await Promise.all([
        apiClient.listInvoices(),
        apiClient.getFinanceLedger().catch(() => ({ accounts: [], transactions: [] })),
      ]);
      setInvoices(invRes.invoices);
      setFinanceAccounts(finRes.accounts);
      await localDb.saveInvoices(invRes.invoices);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const currentLibrary = useMemo(
    () => resolveLibrary(form.groupCode),
    [form.groupCode, resolveLibrary]
  );

  const formTotals = useMemo(
    () =>
      computeInvoiceTotals(
        form.lineItems.map((li) => ({
          id: li.id,
          description: li.description || '—',
          quantity: Number(li.quantity || 0),
          unitPrice: Number(li.unitPrice || 0),
        })),
        form.currency,
        Number(form.discountAmount || 0),
        Number(form.taxRate || 0)
      ),
    [form.lineItems, form.currency, form.discountAmount, form.taxRate]
  );

  const selectedMemberSnapshot = useMemo(() => {
    const member = members.find((m) => m.id === form.memberId);
    return {
      memberId: member?.id ?? '',
      fullName: member?.fullName ?? '',
      organization: member?.organization ?? '',
      title: member?.title ?? '',
      email: member?.email ?? '',
      phone: member?.phone ?? '',
      branchCode: member?.branchCode ?? '',
    };
  }, [members, form.memberId]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((item) => {
      const effective = resolveEffectiveInvoiceStatus(item);
      if (statusFilter !== 'all' && effective !== statusFilter) return false;
      if (currencyFilter !== 'all' && item.currency !== currencyFilter) return false;
      if (q) {
        const hay = `${item.invoiceNumber} ${item.billTo.fullName} ${item.billTo.organization} ${item.billTo.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [invoices, statusFilter, currencyFilter, search]);

  const summaryCounts = useMemo(() => {
    let outstanding = 0;
    let paid = 0;
    for (const item of invoices) {
      const st = resolveEffectiveInvoiceStatus(item);
      if (st === 'issued' || st === 'overdue') outstanding += 1;
      if (st === 'paid') paid += 1;
    }
    return { total: invoices.length, outstanding, paid };
  }, [invoices]);

  const openCreateForm = () => {
    const defaultGroup = currentUser.role === 'admin' ? '' : Array.from(manageableGroupCodes)[0] ?? '';
    const lib = resolveLibrary(defaultGroup);
    setForm({
      invoiceNumber: '',
      groupCode: defaultGroup,
      memberId: activeMembers[0]?.id ?? '',
      currency: 'KRW',
      issueDate: todayStr(),
      dueDate: addDaysStr(14),
      lineItems: [{ id: 'li-1', description: '', quantity: '1', unitPrice: '' }],
      discountAmount: '0',
      taxRate: '0',
      paymentInstructions: '',
      notes: '',
      design: { ...lib.defaultDesign },
    });
    setMode('editor');
  };

  const openEditForm = (item: Invoice) => {
    setForm({
      id: item.id,
      invoiceNumber: item.invoiceNumber,
      groupCode: item.groupCode ?? '',
      memberId: item.memberId,
      currency: item.currency,
      issueDate: item.issueDate,
      dueDate: item.dueDate,
      lineItems: item.lineItems.map((li) => ({
        id: li.id,
        description: li.description,
        quantity: String(li.quantity),
        unitPrice: String(li.unitPrice),
      })),
      discountAmount: String(item.discountAmount),
      taxRate: String(item.taxRate),
      paymentInstructions: item.paymentInstructions,
      notes: item.notes,
      design: { ...item.design },
    });
    setMode('editor');
  };

  const handleSave = async (targetStatus: InvoiceStatus) => {
    setError(null);
    setSaving(true);
    try {
      const res = await apiClient.saveInvoice({
        id: form.id,
        invoiceNumber: form.invoiceNumber.trim() || undefined,
        groupCode: form.groupCode || null,
        memberId: form.memberId,
        currency: form.currency,
        issueDate: form.issueDate,
        dueDate: form.dueDate,
        status: targetStatus,
        lineItems: form.lineItems.map((li) => ({
          id: li.id,
          description: li.description.trim(),
          quantity: Number(li.quantity || 0),
          unitPrice: Number(li.unitPrice || 0),
        })),
        discountAmount: Number(form.discountAmount || 0),
        taxRate: Number(form.taxRate || 0),
        paymentInstructions: form.paymentInstructions,
        notes: form.notes,
        design: form.design,
      });
      const next = form.id
        ? invoices.map((i) => (i.id === form.id ? res.invoice : i))
        : [res.invoice, ...invoices];
      setInvoices(next);
      await localDb.saveInvoices(next);
      setSelectedInvoice(res.invoice);
      setMode('preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    item: Invoice,
    status: InvoiceStatus,
    options?: { accountId?: string; recordToFinance?: boolean }
  ) => {
    setError(null);
    try {
      const res = await apiClient.updateInvoiceStatus(item.id, {
        status,
        accountId: options?.accountId,
        recordToFinance: options?.recordToFinance,
      });
      const next = invoices.map((i) => (i.id === item.id ? res.invoice : i));
      setInvoices(next);
      await localDb.saveInvoices(next);
      if (selectedInvoice?.id === item.id) setSelectedInvoice(res.invoice);
      setPaidModalInvoice(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update invoice status.');
    }
  };

  const handleDelete = async (item: Invoice) => {
    if (!window.confirm(inv.confirmDelete)) return;
    setError(null);
    try {
      await apiClient.deleteInvoice(item.id);
      const next = invoices.filter((i) => i.id !== item.id);
      setInvoices(next);
      await localDb.saveInvoices(next);
      if (selectedInvoice?.id === item.id) {
        setSelectedInvoice(null);
        setMode('list');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.');
    }
  };

  const openPaidModal = (item: Invoice) => {
    const matchingAccounts = financeAccounts.filter(
      (a) => a.currency === item.currency && canManageScope(a.groupCode)
    );
    setSelectedAccountId(matchingAccounts[0]?.id ?? '');
    setRecordToFinance(matchingAccounts.length > 0 && !item.linkedTransactionId);
    setPaidModalInvoice(item);
  };

  const applyHeaderPreset = (presetId: string) => {
    const preset = currentLibrary.headerPresets.find((p) => p.id === presetId);
    setForm((prev) => ({
      ...prev,
      design: preset
        ? {
            ...prev.design,
            headerPresetId: preset.id,
            customHeaderHtml: preset.html,
            headerLogoUrl: preset.logoUrl,
            headerLogoPosition: preset.logoPosition,
            headerLogoHeightPx: preset.logoHeightPx,
            headerBgAssetId: preset.bgAssetId,
            headerBgImageUrl: preset.bgImageUrl,
            headerBgOpacity: preset.bgOpacity,
            headerBgFit: preset.bgFit,
            headerBgFullBleed: preset.bgFullBleed,
            headerShowDivider: preset.showDivider,
          }
        : {
            ...prev.design,
            headerPresetId: NO_SECTION_PRESET_ID,
            customHeaderHtml: undefined,
            headerLogoUrl: undefined,
            headerBgAssetId: undefined,
            headerBgImageUrl: undefined,
          },
    }));
  };

  const applyFooterPreset = (presetId: string) => {
    const preset = currentLibrary.footerPresets.find((p) => p.id === presetId);
    setForm((prev) => ({
      ...prev,
      design: preset
        ? {
            ...prev.design,
            footerPresetId: preset.id,
            customFooterHtml: preset.html,
            footerLogoUrl: preset.logoUrl,
            footerLogoPosition: preset.logoPosition,
            footerLogoHeightPx: preset.logoHeightPx,
            footerBgAssetId: preset.bgAssetId,
            footerBgImageUrl: preset.bgImageUrl,
            footerBgOpacity: preset.bgOpacity,
            footerBgFit: preset.bgFit,
            footerBgFullBleed: preset.bgFullBleed,
            footerShowDivider: preset.showDivider,
          }
        : {
            ...prev.design,
            footerPresetId: NO_SECTION_PRESET_ID,
            customFooterHtml: undefined,
            footerLogoUrl: undefined,
            footerBgAssetId: undefined,
            footerBgImageUrl: undefined,
          },
    }));
  };

  const renderStatusBadge = (item: Invoice) => {
    const st = resolveEffectiveInvoiceStatus(item);
    const variant =
      st === 'paid'
        ? 'ok'
        : st === 'overdue'
          ? 'danger'
          : st === 'issued'
            ? 'accent'
            : 'default';
    const label =
      st === 'draft'
        ? inv.statusDraft
        : st === 'issued'
          ? inv.statusIssued
          : st === 'paid'
            ? inv.statusPaid
            : st === 'overdue'
              ? inv.statusOverdue
              : inv.statusVoid;
    return <Badge variant={variant}>{label}</Badge>;
  };

  const matchingPaidAccounts = useMemo(() => {
    if (!paidModalInvoice) return [];
    return financeAccounts.filter(
      (a) => a.currency === paidModalInvoice.currency && canManageScope(a.groupCode)
    );
  }, [financeAccounts, paidModalInvoice, canManageScope]);

  const stepAmount = CURRENCY_META[form.currency].decimals > 0 ? '0.01' : '1';

  return (
    <div className="space-y-6">
      <PageHeader
        title={inv.title}
        subtitle={inv.subtitle}
        badge={<Badge variant="accent">{invoices.length}</Badge>}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {mode !== 'list' && (
              <Button variant="secondary" size="sm" onClick={() => setMode('list')}>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                {inv.backToListBtn}
              </Button>
            )}
            {mode === 'preview' && selectedInvoice && (
              <>
                <Button variant="secondary" size="sm" onClick={() => window.print()}>
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  {inv.printBtn}
                </Button>
                {canManageScope(selectedInvoice.groupCode) && selectedInvoice.status === 'draft' && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleStatusChange(selectedInvoice, 'issued')}
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {inv.issueBtn}
                  </Button>
                )}
                {canManageScope(selectedInvoice.groupCode) &&
                  (selectedInvoice.status === 'issued' || selectedInvoice.status === 'overdue') && (
                    <Button variant="primary" size="sm" onClick={() => openPaidModal(selectedInvoice)}>
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      {inv.markPaidBtn}
                    </Button>
                  )}
              </>
            )}
            {mode === 'list' && canManageAny && (
              <Button variant="primary" size="sm" onClick={openCreateForm}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                {inv.createBtn}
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

      {!canManageAny && mode === 'list' && (
        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-4 py-2.5 text-xs text-[var(--kcn-text-muted)]">
          {inv.readOnlyNotice}
        </div>
      )}

      {/* MODE 1: LIST */}
      {mode === 'list' && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{inv.summaryTotal}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums">{summaryCounts.total}</div>
            </div>
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{inv.summaryOutstanding}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--kcn-warn)]">
                {summaryCounts.outstanding}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{inv.summaryPaid}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--kcn-ok)]">
                {summaryCounts.paid}
              </div>
            </div>
          </div>

          <SectionCard>
            <div className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Select
                label={inv.colStatus}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | InvoiceStatus)}
                options={[
                  { value: 'all', label: inv.statusAll },
                  { value: 'draft', label: inv.statusDraft },
                  { value: 'issued', label: inv.statusIssued },
                  { value: 'paid', label: inv.statusPaid },
                  { value: 'overdue', label: inv.statusOverdue },
                  { value: 'void', label: inv.statusVoid },
                ]}
              />
              <Select
                label={inv.fieldCurrency}
                value={currencyFilter}
                onChange={(e) => setCurrencyFilter(e.target.value as 'all' | CurrencyCode)}
                options={[
                  { value: 'all', label: inv.currencyAll },
                  ...SUPPORTED_CURRENCIES.map((c) => ({ value: c, label: CURRENCY_META[c].label })),
                ]}
              />
              <Input
                label={inv.colMember}
                type="search"
                placeholder={inv.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">{inv.colInvoiceNo}</th>
                    <th className="px-4 py-3">{inv.colMember}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{inv.colIssueDate}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{inv.colDueDate}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{inv.colTotal}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{inv.colStatus}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{inv.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kcn-border)]">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                        {t.common.loading}
                      </td>
                    </tr>
                  ) : filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                        {inv.emptyList}
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((item) => {
                      const editable = canManageScope(item.groupCode);
                      const effStatus = resolveEffectiveInvoiceStatus(item);
                      return (
                        <tr key={item.id} className="hover:bg-[var(--kcn-surface-alt)]/50 transition-colors">
                          <td className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap">
                            {item.invoiceNumber}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium">{item.billTo.fullName}</div>
                            <div className="text-xs text-[var(--kcn-text-muted)]">
                              {item.billTo.organization}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                            {item.issueDate}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                            {item.dueDate}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                            {formatCurrencyAmount(item.totalAmount, item.currency, locale)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {renderStatusBadge(item)}
                              {item.linkedTransactionId && (
                                <Badge variant="ok">{inv.linkedToFinanceBadge}</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title={inv.printBtn}
                                aria-label={inv.printBtn}
                                onClick={() => {
                                  setSelectedInvoice(item);
                                  setMode('preview');
                                }}
                                className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                              >
                                <Eye className="w-4 h-4" aria-hidden="true" />
                              </button>
                              {editable && effStatus !== 'paid' && effStatus !== 'void' && (
                                <button
                                  type="button"
                                  title={inv.editBtn}
                                  aria-label={inv.editBtn}
                                  onClick={() => openEditForm(item)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                              {editable && (effStatus === 'issued' || effStatus === 'overdue') && (
                                <button
                                  type="button"
                                  title={inv.markPaidBtn}
                                  aria-label={inv.markPaidBtn}
                                  onClick={() => openPaidModal(item)}
                                  className="p-1.5 rounded-md text-[var(--kcn-ok)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                              {editable && effStatus !== 'void' && effStatus !== 'paid' && (
                                <button
                                  type="button"
                                  title={inv.voidBtn}
                                  aria-label={inv.voidBtn}
                                  onClick={() => {
                                    if (window.confirm(inv.confirmVoid)) {
                                      void handleStatusChange(item, 'void');
                                    }
                                  }}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-warn)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <XCircle className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                              {editable && (
                                <button
                                  type="button"
                                  title={inv.deleteBtn}
                                  aria-label={inv.deleteBtn}
                                  onClick={() => void handleDelete(item)}
                                  className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}

      {/* MODE 2: CREATE / EDIT WITH LIVE GLOBAL STANDARD PREVIEW */}
      {mode === 'editor' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
          <SectionCard className="xl:col-span-5">
            <div className="p-4 flex items-center justify-between">
              <h2 className="text-base font-bold">
                {form.id ? inv.formHeadingEdit : inv.formHeadingCreate}
              </h2>
              <Badge variant="accent">{form.currency}</Badge>
            </div>

            <div className="p-4 space-y-4">
              <Select
                label={inv.fieldMember}
                required
                value={form.memberId}
                onChange={(e) => setForm((prev) => ({ ...prev, memberId: e.target.value }))}
                options={[
                  { value: '', label: inv.fieldSelectMember },
                  ...activeMembers.map((m) => ({
                    value: m.id,
                    label: `${m.fullName} · ${m.organization} (${m.branchCode})`,
                  })),
                ]}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Select
                  label={inv.fieldGroupScope}
                  value={form.groupCode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    const lib = resolveLibrary(nextCode);
                    setForm((prev) => ({
                      ...prev,
                      groupCode: nextCode,
                      design: { ...lib.defaultDesign },
                    }));
                  }}
                  options={[
                    ...(currentUser.role === 'admin' ? [{ value: '', label: inv.scopeOrg }] : []),
                    ...groups
                      .filter((g) => currentUser.role === 'admin' || manageableGroupCodes.has(g.code))
                      .map((g) => ({ value: g.code, label: `${g.name} (${g.code})` })),
                  ]}
                />
                <Select
                  label={inv.fieldCurrency}
                  value={form.currency}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, currency: e.target.value as CurrencyCode }))
                  }
                  options={SUPPORTED_CURRENCIES.map((c) => ({
                    value: c,
                    label: CURRENCY_META[c].label,
                  }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label={inv.fieldInvoiceNo}
                  placeholder="INV-HQ-2026-0001"
                  value={form.invoiceNumber}
                  onChange={(e) => setForm((prev) => ({ ...prev, invoiceNumber: e.target.value }))}
                />
                <Input
                  label={inv.fieldIssueDate}
                  type="date"
                  required
                  value={form.issueDate}
                  onChange={(e) => setForm((prev) => ({ ...prev, issueDate: e.target.value }))}
                />
                <Input
                  label={inv.fieldDueDate}
                  type="date"
                  required
                  value={form.dueDate}
                  onChange={(e) => setForm((prev) => ({ ...prev, dueDate: e.target.value }))}
                />
              </div>

              {/* Official Header & Footer Preset Reuse */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Select
                  label={inv.fieldLayoutPreset}
                  value={form.design.layoutPreset ?? 'kcn-standard'}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      design: {
                        ...prev.design,
                        layoutPreset: e.target.value as DocumentLayoutPreset,
                      },
                    }))
                  }
                  options={[
                    { value: 'kcn-standard', label: 'KCN Standard' },
                    { value: 'kr-official', label: 'KR Official' },
                    { value: 'id-dinas', label: 'ID Surat Dinas' },
                  ]}
                />
                <Select
                  label={inv.fieldHeaderPreset}
                  value={
                    !form.design.headerPresetId || form.design.headerPresetId === NO_SECTION_PRESET_ID
                      ? ''
                      : form.design.headerPresetId
                  }
                  onChange={(e) => applyHeaderPreset(e.target.value)}
                  options={[
                    { value: '', label: t.design.legacyHeaderOption },
                    ...currentLibrary.headerPresets.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
                <Select
                  label={inv.fieldFooterPreset}
                  value={
                    !form.design.footerPresetId || form.design.footerPresetId === NO_SECTION_PRESET_ID
                      ? ''
                      : form.design.footerPresetId
                  }
                  onChange={(e) => applyFooterPreset(e.target.value)}
                  options={[
                    { value: '', label: t.design.legacyFooterOption },
                    ...currentLibrary.footerPresets.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
              </div>

              {/* Line Items */}
              <div className="space-y-2.5 pt-2 border-t border-[var(--kcn-border)]">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{inv.lineItemsHeading}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        lineItems: [
                          ...prev.lineItems,
                          {
                            id: `li-${Date.now()}`,
                            description: '',
                            quantity: '1',
                            unitPrice: '',
                          },
                        ],
                      }))
                    }
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {inv.addLineItemBtn}
                  </Button>
                </div>

                {form.lineItems.map((li, idx) => (
                  <div
                    key={li.id}
                    className="grid grid-cols-12 gap-2 items-end rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)]/40 p-2.5"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <Input
                        label={idx === 0 ? inv.colItemDesc : undefined}
                        placeholder={inv.colItemDesc}
                        value={li.description}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            lineItems: prev.lineItems.map((item) =>
                              item.id === li.id ? { ...item, description: e.target.value } : item
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <Input
                        label={idx === 0 ? inv.colQty : undefined}
                        type="number"
                        min="1"
                        step="1"
                        value={li.quantity}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            lineItems: prev.lineItems.map((item) =>
                              item.id === li.id ? { ...item, quantity: e.target.value } : item
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <Input
                        label={idx === 0 ? inv.colUnitPrice : undefined}
                        type="number"
                        min="0"
                        step={stepAmount}
                        placeholder="0"
                        value={li.unitPrice}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            lineItems: prev.lineItems.map((item) =>
                              item.id === li.id ? { ...item, unitPrice: e.target.value } : item
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                      <button
                        type="button"
                        disabled={form.lineItems.length <= 1}
                        aria-label={inv.deleteBtn}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            lineItems: prev.lineItems.filter((item) => item.id !== li.id),
                          }))
                        }
                        className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={`${inv.discountLabel} (${form.currency})`}
                  type="number"
                  min="0"
                  step={stepAmount}
                  value={form.discountAmount}
                  onChange={(e) => setForm((prev) => ({ ...prev, discountAmount: e.target.value }))}
                />
                <Input
                  label={inv.taxRateLabel}
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={form.taxRate}
                  onChange={(e) => setForm((prev) => ({ ...prev, taxRate: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-[var(--kcn-text)]">
                  {inv.paymentInstructionsLabel}
                </label>
                <textarea
                  rows={3}
                  placeholder={inv.paymentInstructionsPlaceholder}
                  value={form.paymentInstructions}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, paymentInstructions: e.target.value }))
                  }
                  className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-[var(--kcn-text)]">
                  {inv.notesLabel}
                </label>
                <textarea
                  rows={2}
                  placeholder={inv.notesPlaceholder}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[var(--kcn-border)]">
                <Button
                  type="button"
                  variant="secondary"
                  loading={saving}
                  disabled={!form.memberId}
                  onClick={() => void handleSave('draft')}
                >
                  {inv.saveDraftBtn}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={saving}
                  disabled={!form.memberId}
                  onClick={() => void handleSave('issued')}
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  {inv.saveIssueBtn}
                </Button>
              </div>
            </div>
          </SectionCard>

          {/* Live A4 Global Standard Invoice Preview */}
          <div className="xl:col-span-7 space-y-2">
            <div className="text-xs font-semibold text-[var(--kcn-text-muted)] px-1">
              {inv.previewHeading}
            </div>
            <div className="overflow-x-auto pb-4">
              <InvoicePaper
                t={t}
                locale={locale}
                invoiceNumber={form.invoiceNumber.trim() || 'INV-PREVIEW'}
                issueDate={form.issueDate}
                dueDate={form.dueDate}
                currency={form.currency}
                status="draft"
                billTo={selectedMemberSnapshot}
                lineItems={formTotals.lineItems}
                subtotalAmount={formTotals.subtotalAmount}
                discountAmount={formTotals.discountAmount}
                taxRate={formTotals.taxRate}
                taxAmount={formTotals.taxAmount}
                totalAmount={formTotals.totalAmount}
                paymentInstructions={form.paymentInstructions}
                notes={form.notes}
                design={form.design}
              />
            </div>
          </div>
        </div>
      )}

      {/* MODE 3: FULL A4 PREVIEW / PRINT */}
      {mode === 'preview' && selectedInvoice && (
        <div className="overflow-x-auto pb-6">
          <InvoicePaper
            t={t}
            locale={locale}
            invoiceNumber={selectedInvoice.invoiceNumber}
            issueDate={selectedInvoice.issueDate}
            dueDate={selectedInvoice.dueDate}
            currency={selectedInvoice.currency}
            status={resolveEffectiveInvoiceStatus(selectedInvoice)}
            billTo={selectedInvoice.billTo}
            lineItems={selectedInvoice.lineItems}
            subtotalAmount={selectedInvoice.subtotalAmount}
            discountAmount={selectedInvoice.discountAmount}
            taxRate={selectedInvoice.taxRate}
            taxAmount={selectedInvoice.taxAmount}
            totalAmount={selectedInvoice.totalAmount}
            paymentInstructions={selectedInvoice.paymentInstructions}
            notes={selectedInvoice.notes}
            design={selectedInvoice.design}
            verificationToken={selectedInvoice.verificationToken}
            paidAt={selectedInvoice.paidAt}
          />
        </div>
      )}

      {/* Mark as Paid Modal (with optional auto-posting to Finance Ledger) */}
      <Modal
        isOpen={Boolean(paidModalInvoice)}
        onClose={() => setPaidModalInvoice(null)}
        title={inv.paidModalTitle}
        size="md"
      >
        {paidModalInvoice && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] p-3 text-sm space-y-1">
              <div className="font-mono font-bold">{paidModalInvoice.invoiceNumber}</div>
              <div className="text-xs text-[var(--kcn-text-muted)]">
                {paidModalInvoice.billTo.fullName} · {paidModalInvoice.billTo.organization}
              </div>
              <div className="font-mono text-base font-bold text-[var(--kcn-ok)]">
                {formatCurrencyAmount(paidModalInvoice.totalAmount, paidModalInvoice.currency, locale)}
              </div>
            </div>

            {!paidModalInvoice.linkedTransactionId && matchingPaidAccounts.length > 0 ? (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordToFinance}
                    onChange={(e) => setRecordToFinance(e.target.checked)}
                    className="rounded"
                  />
                  <span>{inv.recordToFinanceLabel}</span>
                </label>

                {recordToFinance && (
                  <Select
                    label={inv.selectFinanceAccount}
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    options={matchingPaidAccounts.map((a) => ({
                      value: a.id,
                      label: `${a.name} (${a.accountType === 'bank' ? t.finance.accountTypeBank : t.finance.accountTypeCash} · ${a.currency})`,
                    }))}
                  />
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--kcn-text-muted)]">{inv.noMatchingAccount}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPaidModalInvoice(null)}>
                {t.finance.cancelBtn}
              </Button>
              <Button
                variant="primary"
                onClick={() =>
                  void handleStatusChange(paidModalInvoice, 'paid', {
                    recordToFinance: recordToFinance && Boolean(selectedAccountId),
                    accountId: selectedAccountId || undefined,
                  })
                }
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                {inv.markPaidBtn}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
