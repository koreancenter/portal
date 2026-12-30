import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  FileText,
  MessageSquare,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  Invoice,
  Locale,
  Member,
  OfficialDocument,
  ScheduleEvent,
} from '../types';
import { formatCurrencyAmount } from '../utils/finance';
import type { WorkspaceNavItem, WorkspaceTab } from './WorkspaceSidebar';

interface CommandPaletteProps {
  isOpen: boolean;
  t: TranslationDict;
  locale: Locale;
  currentUserId: string;
  navItems: WorkspaceNavItem[];
  documents: OfficialDocument[];
  members: Member[];
  onClose: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenDocument: (docId: string) => void;
  onStartDirectMessage: (memberId: string) => void;
}

interface PaletteEntry {
  key: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onRun: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  t,
  locale,
  currentUserId,
  navItems,
  documents,
  members,
  onClose,
  onSelectTab,
  onOpenDocument,
  onStartDirectMessage,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [scheduleEvents, setScheduleEvents] = useState<ScheduleEvent[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [lazyLoaded, setLazyLoaded] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    if (!lazyLoaded) {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10);
      const to = new Date(now.getFullYear(), now.getMonth() + 6, 28).toISOString().slice(0, 10);
      void Promise.all([
        apiClient.listScheduleEvents(from, to).catch(() => ({ events: [] })),
        apiClient.listInvoices().catch(() => ({ invoices: [] })),
      ]).then(([schedRes, invRes]) => {
        setScheduleEvents(schedRes.events);
        setInvoices(invRes.invoices);
        setLazyLoaded(true);
      });
    }
  }, [isOpen, lazyLoaded]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    for (const nav of navItems) {
      if (!q || nav.label.toLowerCase().includes(q) || (nav.section || '').toLowerCase().includes(q)) {
        out.push({
          key: `nav:${nav.id}`,
          group: t.nav.quickJumpGroupMenu,
          title: nav.label,
          subtitle: nav.section,
          icon: nav.icon,
          onRun: () => {
            onSelectTab(nav.id);
            onClose();
          },
        });
      }
    }

    for (const doc of documents.slice(0, 40)) {
      if (!q && out.length >= 12) break;
      const hay = `${doc.docNumber} ${doc.title} ${doc.category} ${doc.branchCode}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          key: `doc:${doc.id}`,
          group: t.nav.quickJumpGroupDoc,
          title: doc.title,
          subtitle: doc.docNumber,
          icon: <FileText className="w-4 h-4" />,
          onRun: () => {
            onOpenDocument(doc.id);
            onClose();
          },
        });
      }
    }

    for (const mem of members) {
      if (mem.status !== 'active' || mem.id === currentUserId) continue;
      if (!q && out.length >= 16) break;
      const hay = `${mem.fullName} ${mem.organization} ${mem.branchCode} ${mem.title}`.toLowerCase();
      if (q && hay.includes(q)) {
        out.push({
          key: `mem:${mem.id}`,
          group: t.nav.quickJumpGroupMember,
          title: mem.fullName,
          subtitle: `${mem.organization} (${mem.branchCode})`,
          icon: <MessageSquare className="w-4 h-4" />,
          onRun: () => {
            onStartDirectMessage(mem.id);
            onClose();
          },
        });
      }
    }

    if (q) {
      for (const evt of scheduleEvents) {
        const hay = `${evt.title} ${evt.description} ${evt.startAt}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            key: `evt:${evt.id}`,
            group: t.nav.quickJumpGroupSchedule,
            title: evt.title,
            subtitle: evt.startAt.slice(0, 10),
            icon: <CalendarDays className="w-4 h-4" />,
            onRun: () => {
              onSelectTab('schedule');
              onClose();
            },
          });
        }
      }

      for (const inv of invoices) {
        const total = formatCurrencyAmount(inv.totalAmount, inv.currency, locale);
        const hay = `${inv.invoiceNumber} ${inv.billTo.fullName} ${inv.billTo.organization} ${total}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            key: `inv:${inv.id}`,
            group: t.nav.quickJumpGroupInvoice,
            title: `${inv.invoiceNumber} · ${inv.billTo.fullName}`,
            subtitle: total,
            icon: <Receipt className="w-4 h-4" />,
            onRun: () => {
              onSelectTab('invoices');
              onClose();
            },
          });
        }
      }
    }

    return out.slice(0, 24);
  }, [
    query,
    navItems,
    documents,
    members,
    currentUserId,
    scheduleEvents,
    invoices,
    locale,
    t.nav,
    onSelectTab,
    onOpenDocument,
    onStartDirectMessage,
    onClose,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.nav.quickJumpBtn}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
    >
      <div className="fixed inset-0 bg-black/65" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--kcn-border)] px-4 py-3">
          <Search className="w-4 h-4 text-[var(--kcn-text-muted)] shrink-0" aria-hidden="true" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  entries.length ? (prev - 1 + entries.length) % entries.length : 0
                );
              } else if (e.key === 'Enter' && entries[selectedIndex]) {
                e.preventDefault();
                entries[selectedIndex].onRun();
              }
            }}
            placeholder={t.nav.quickJumpPlaceholder}
            className="flex-1 bg-transparent text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] outline-none"
          />
          <button
            type="button"
            aria-label={t.common.close}
            onClick={onClose}
            className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-0.5">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--kcn-text-muted)]">
              {t.nav.quickJumpEmpty}
            </div>
          ) : (
            entries.map((entry, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={entry.onRun}
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                      : 'text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)]'
                  }`}
                >
                  <span className="shrink-0 opacity-85" aria-hidden="true">
                    {entry.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium truncate">{entry.title}</span>
                    {entry.subtitle && (
                      <span className="block text-xs text-[var(--kcn-text-muted)] truncate">
                        {entry.subtitle}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 rounded border border-[var(--kcn-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--kcn-text-subtle)]">
                    {entry.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
