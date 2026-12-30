import React, { useMemo, useState } from 'react';
import { CalendarDays, FileText, Receipt, Search, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  ChatEntityRef,
  Invoice,
  Locale,
  OfficialDocument,
  ScheduleEvent,
} from '../types';
import { formatCurrencyAmount } from '../utils/finance';

interface SlashEntityPickerProps {
  t: TranslationDict;
  locale: Locale;
  initialQuery?: string;
  documents: OfficialDocument[];
  scheduleEvents: ScheduleEvent[];
  invoices: Invoice[];
  onSelect: (ref: ChatEntityRef) => void;
  onClose: () => void;
}

type EntityTab = 'all' | 'document' | 'schedule' | 'invoice';

export const SlashEntityPicker: React.FC<SlashEntityPickerProps> = ({
  t,
  locale,
  initialQuery = '',
  documents,
  scheduleEvents,
  invoices,
  onSelect,
  onClose,
}) => {
  const m = t.messenger;
  const [tab, setTab] = useState<EntityTab>(() => {
    const q = initialQuery.trim().toLowerCase();
    if (q === '공문' || q === 'doc' || q === 'surat') return 'document';
    if (q === '일정' || q === 'schedule' || q === 'jadwal') return 'schedule';
    if (q === '인보이스' || q === 'invoice' || q === 'faktur') return 'invoice';
    return 'all';
  });
  const [search, setSearch] = useState(() => {
    const q = initialQuery.trim().toLowerCase();
    if (['공문', 'doc', 'surat', '일정', 'schedule', 'jadwal', '인보이스', 'invoice', 'faktur'].includes(q)) {
      return '';
    }
    return initialQuery;
  });

  const items = useMemo<ChatEntityRef[]>(() => {
    const q = search.trim().toLowerCase();
    const out: ChatEntityRef[] = [];

    if (tab === 'all' || tab === 'document') {
      for (const doc of documents) {
        const hay = `${doc.docNumber} ${doc.title} ${doc.category} ${doc.branchCode}`.toLowerCase();
        if (!q || hay.includes(q)) {
          out.push({
            kind: 'document',
            id: doc.id,
            title: doc.title,
            subtitle: doc.docNumber,
          });
        }
      }
    }

    if (tab === 'all' || tab === 'schedule') {
      for (const evt of scheduleEvents) {
        const dateLabel = evt.startAt.slice(0, 10);
        const hay = `${evt.title} ${evt.description} ${dateLabel}`.toLowerCase();
        if (!q || hay.includes(q)) {
          out.push({
            kind: 'schedule',
            id: evt.id,
            title: evt.title,
            subtitle: dateLabel,
          });
        }
      }
    }

    if (tab === 'all' || tab === 'invoice') {
      for (const inv of invoices) {
        const totalStr = formatCurrencyAmount(inv.totalAmount, inv.currency, locale);
        const hay = `${inv.invoiceNumber} ${inv.billTo.fullName} ${inv.billTo.organization} ${totalStr}`.toLowerCase();
        if (!q || hay.includes(q)) {
          out.push({
            kind: 'invoice',
            id: inv.id,
            title: `${inv.invoiceNumber} · ${inv.billTo.fullName}`,
            subtitle: totalStr,
          });
        }
      }
    }

    return out.slice(0, 30);
  }, [tab, search, documents, scheduleEvents, invoices, locale]);

  return (
    <div
      role="dialog"
      aria-label={m.slashPickerTitle}
      className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl overflow-hidden w-full max-w-md"
    >
      <div className="px-3 py-2 border-b border-[var(--kcn-border)] flex items-center justify-between gap-2 bg-[var(--kcn-surface-alt)]/60">
        <span className="text-xs font-bold text-[var(--kcn-text)]">{m.slashPickerTitle}</span>
        <button
          type="button"
          aria-label={t.common.close}
          onClick={onClose}
          className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="p-2 border-b border-[var(--kcn-border)] space-y-2">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'all', label: m.slashTabAll },
              { id: 'document', label: m.slashTabDoc },
              { id: 'schedule', label: m.slashTabSchedule },
              { id: 'invoice', label: m.slashTabInvoice },
            ] as const
          ).map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={`rounded-md px-2 py-1 text-xs font-medium cursor-pointer transition-colors ${
                tab === entry.id
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                  : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)]'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--kcn-text-muted)]" />
          <input
            type="search"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && items.length > 0) {
                e.preventDefault();
                onSelect(items[0]);
              }
            }}
            placeholder={m.slashSearchPlaceholder}
            className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] pl-8 pr-3 py-1.5 text-xs text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
          />
        </div>
      </div>

      <div className="max-h-56 overflow-y-auto divide-y divide-[var(--kcn-border)]/60">
        {items.length === 0 ? (
          <div className="p-4 text-center text-xs text-[var(--kcn-text-muted)]">
            {m.slashEmpty}
          </div>
        ) : (
          items.map((item) => (
            <button
              key={`${item.kind}:${item.id}`}
              type="button"
              onClick={() => onSelect(item)}
              className="w-full px-3 py-2 text-left flex items-center gap-2.5 hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer"
            >
              <span className="shrink-0 text-[var(--kcn-accent)]">
                {item.kind === 'document' ? (
                  <FileText className="w-4 h-4" aria-hidden="true" />
                ) : item.kind === 'schedule' ? (
                  <CalendarDays className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Receipt className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate text-[var(--kcn-text)]">
                  {item.title}
                </div>
                {item.subtitle && (
                  <div className="font-mono text-[11px] text-[var(--kcn-text-muted)] truncate">
                    {item.subtitle}
                  </div>
                )}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
