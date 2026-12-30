import React, { useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit3,
  Link2,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  Announcement,
  AnnouncementInput,
  AuthUser,
  ChatEntityRef,
  GroupMembership,
  Invoice,
  Locale,
  MemberGroup,
  OfficialDocument,
  ScheduleEvent,
} from '../types';
import { buildEntityLinkHtml, parseEntityHref } from '../utils/messenger';
import { sanitizeDocumentHtml } from '../utils/sanitize';
import { SlashEntityPicker } from './SlashEntityPicker';
import { Badge, Button, PageHeader, SectionCard } from './ui';
import { TiptapWordProcessor, type TiptapWordProcessorHandle } from './TiptapWordProcessor';

interface AnnouncementsPanelProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  groupMemberships: GroupMembership[];
  groups: MemberGroup[];
  documents: OfficialDocument[];
  announcements: Announcement[];
  onSave: (input: AnnouncementInput & { id?: string }) => Promise<Announcement>;
  onDelete: (announcementId: string) => Promise<void>;
  onMarkRead: (announcementId: string) => Promise<void>;
  onNavigateEntity?: (ref: ChatEntityRef) => void;
}

function toDateTimeLocal(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function fromDateTimeLocal(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

interface MultiSelectDropdownProps {
  label: string;
  allLabel: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  onChange: (values: string[]) => void;
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  label,
  allLabel,
  options,
  selected,
  onChange,
}) => {
  const selectedLabels = options
    .filter((option) => selected.includes(option.value))
    .map((option) => option.label);
  const summary = selectedLabels.length === 0
    ? allLabel
    : selectedLabels.length <= 2
      ? selectedLabels.join(', ')
      : `${selectedLabels[0]} +${selectedLabels.length - 1}`;

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-semibold">{label}</span>
      <details className="group relative">
        <summary className="flex h-10 min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm outline-none hover:border-[var(--kcn-text-subtle)] [&::-webkit-details-marker]:hidden">
          <span className="truncate">{summary}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--kcn-text-muted)] transition-transform group-open:rotate-180" />
        </summary>
        <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-1.5 shadow-xl">
          {options.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-[var(--kcn-surface-alt)]"
            >
              <input
                type="checkbox"
                checked={selected.includes(option.value)}
                onChange={() =>
                  onChange(
                    selected.includes(option.value)
                      ? selected.filter((value) => value !== option.value)
                      : [...selected, option.value]
                  )
                }
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </details>
    </div>
  );
};

interface EditorState extends AnnouncementInput {
  id?: string;
}

function initialEditor(announcement?: Announcement): EditorState {
  return {
    id: announcement?.id,
    title: announcement?.title ?? '',
    bodyHtml: announcement?.bodyHtml ?? '<p></p>',
    audienceScope: announcement?.audienceScope ?? 'organization',
    groupCodes: announcement?.groupCodes ?? [],
    priority: announcement?.priority ?? 'normal',
    status: announcement?.status ?? 'draft',
    pinned: announcement?.pinned ?? false,
    publishAt: announcement?.publishAt,
    expiresAt: announcement?.expiresAt,
  };
}

export const AnnouncementsPanel: React.FC<AnnouncementsPanelProps> = ({
  t,
  locale,
  currentUser,
  groupMemberships,
  groups,
  documents,
  announcements,
  onSave,
  onDelete,
  onMarkRead,
  onNavigateEntity,
}) => {
  const editorRef = useRef<TiptapWordProcessorHandle | null>(null);
  const [slashPickerOpen, setSlashPickerOpen] = useState(false);
  const [scheduleEvents, setScheduleEvents] = useState<ScheduleEvent[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [slashEntitiesLoaded, setSlashEntitiesLoaded] = useState(false);

  const openSlashPicker = useCallback(() => {
    setSlashPickerOpen(true);
    if (!slashEntitiesLoaded) {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth() - 3, 1).toISOString().slice(0, 10);
      const to = new Date(now.getFullYear(), now.getMonth() + 6, 28).toISOString().slice(0, 10);
      void Promise.all([
        apiClient.listScheduleEvents(from, to).catch(() => ({ events: [] })),
        apiClient.listInvoices().catch(() => ({ invoices: [] })),
      ]).then(([schedRes, invRes]) => {
        setScheduleEvents(schedRes.events);
        setInvoices(invRes.invoices);
        setSlashEntitiesLoaded(true);
      });
    }
  }, [slashEntitiesLoaded]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canModify = currentUser.role === 'admin' || groupMemberships.some((membership) => membership.groupRole !== 'viewer');
  const canCreate = currentUser.id === 'admin-root' || (currentUser.role === 'author' && canModify);

  const openEditor = (announcement?: Announcement) => {
    setError('');
    setEditor(initialEditor(announcement));
  };

  const saveEditor = async () => {
    if (!editor) return;
    setBusy(true);
    setError('');
    try {
      const saved = await onSave(editor);
      setEditor(null);
      setExpandedId(saved.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t.announcements.saveError);
    } finally {
      setBusy(false);
    }
  };

  const toggleExpanded = async (announcement: Announcement) => {
    const opening = expandedId !== announcement.id;
    setExpandedId(opening ? announcement.id : null);
    if (opening && announcement.status === 'published' && !announcement.readAt) {
      try {
        await onMarkRead(announcement.id);
      } catch (readError) {
        console.error('Failed to mark announcement as read.', readError);
      }
    }
  };

  const deleteAnnouncement = async (announcement: Announcement) => {
    if (!window.confirm(t.announcements.confirmDelete)) return;
    setError('');
    try {
      await onDelete(announcement.id);
      if (expandedId === announcement.id) setExpandedId(null);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : t.announcements.deleteError);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      <PageHeader
        title={t.announcements.title}
        badge={
          <Badge variant="accent">
            {announcements.filter((item) => item.status === 'published' && !item.readAt).length}
          </Badge>
        }
        actions={canCreate && (
          <Button type="button" variant="primary" onClick={() => openEditor()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t.announcements.new}
          </Button>
        )}
      />

      <SectionCard>
        {error && !editor && (
          <p role="alert" className="p-4 text-sm text-[var(--kcn-danger)]">{error}</p>
        )}

        {announcements.length === 0 ? (
          <p className="p-5 text-sm text-[var(--kcn-text-muted)]">{t.announcements.empty}</p>
        ) : (
          announcements.map((announcement) => {
            const expanded = expandedId === announcement.id;
            const priorityClass =
              announcement.priority === 'urgent'
                ? 'bg-red-500/10 text-red-500'
                : announcement.priority === 'important'
                ? 'bg-amber-500/10 text-amber-600'
                : 'bg-[var(--kcn-surface-alt)] text-[var(--kcn-text-muted)]';
            return (
              <article key={announcement.id}>
                <div className="flex items-start gap-3 px-4 py-3 sm:px-5">
                  <button
                    type="button"
                    onClick={() => void toggleExpanded(announcement)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {announcement.pinned && (
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${priorityClass}`}>
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          {t.announcements.pinned}
                        </span>
                      )}
                      {announcement.priority !== 'normal' && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${priorityClass}`}>
                          {announcement.priority === 'urgent' ? t.announcements.urgent : t.announcements.important}
                        </span>
                      )}
                      {announcement.status !== 'published' && (
                        <span className="rounded-full bg-[var(--kcn-surface-alt)] px-2 py-0.5 text-[11px] text-[var(--kcn-text-muted)]">
                          {announcement.status === 'draft' ? t.announcements.draft : t.announcements.archived}
                        </span>
                      )}
                      {announcement.status === 'published' && !announcement.readAt && (
                        <span className="rounded-full bg-[var(--kcn-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--kcn-accent)]">
                          {t.announcements.unread}
                        </span>
                      )}
                      <h3 className={`truncate text-sm ${announcement.readAt ? 'text-[var(--kcn-text)]' : 'font-semibold text-[var(--kcn-text)]'}`}>
                        {announcement.title}
                      </h3>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--kcn-text-muted)]">
                      <span>{announcement.authorName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{announcement.publishedAt?.slice(0, 16).replace('T', ' ') ?? announcement.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {announcement.audienceScope === 'organization'
                          ? t.announcements.organization
                          : announcement.groupCodes.map((code) => groups.find((group) => group.code === code)?.name ?? code).join(', ')}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleExpanded(announcement)}
                    aria-label={expanded ? t.common.close : t.announcements.title}
                    className="mt-0.5 rounded-md p-1.5 text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)]"
                  >
                    {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                </div>
                {expanded && (
                  <div className="bg-[var(--kcn-bg)] px-4 py-3 sm:px-5">
                    <div
                      className="tiptap-editor-content !min-h-0 text-sm leading-6 text-[var(--kcn-text)]"
                      onClick={(event) => {
                        const anchor = (event.target as HTMLElement | null)?.closest('a');
                        const parsed = parseEntityHref(anchor?.getAttribute('href'));
                        if (parsed && onNavigateEntity) {
                          event.preventDefault();
                          onNavigateEntity({
                            kind: parsed.kind,
                            id: parsed.id,
                            title: anchor?.textContent?.trim() || '',
                          });
                        }
                      }}
                      dangerouslySetInnerHTML={{ __html: sanitizeDocumentHtml(announcement.bodyHtml) }}
                    />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--kcn-border)] pt-2">
                      <span className="text-xs text-[var(--kcn-text-muted)]">
                        {t.announcements.author}: {announcement.authorName} ({announcement.authorLoginId})
                      </span>
                      {announcement.canManage && canModify && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditor(announcement)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--kcn-border-strong)] px-2.5 py-1.5 text-xs hover:bg-[var(--kcn-surface-alt)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            {t.announcements.edit}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteAnnouncement(announcement)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 px-2.5 py-1.5 text-xs text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t.announcements.delete}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </SectionCard>

      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6">
          <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--kcn-border)] px-5 py-4">
              <h2 className="text-lg font-bold">{editor.id ? t.announcements.edit : t.announcements.new}</h2>
              <button type="button" onClick={() => setEditor(null)} disabled={busy} className="rounded-md p-2 hover:bg-[var(--kcn-surface-alt)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-5 overflow-y-auto p-4 sm:p-5">
              <div className="space-y-1.5">
                <label htmlFor="announcement-title" className="block text-sm font-semibold">
                  {t.announcements.titleLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="announcement-title"
                    value={editor.title}
                    maxLength={160}
                    onChange={(event) => setEditor({ ...editor, title: event.target.value })}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2.5 outline-none focus:border-[var(--kcn-accent)]"
                  />
                  <label className="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--kcn-border)] px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={editor.pinned}
                      onChange={(event) => setEditor({ ...editor, pinned: event.target.checked })}
                    />
                    <Pin className="h-4 w-4" />
                    {t.announcements.pin}
                  </label>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t.announcements.contentLabel}</span>
                  <button
                    type="button"
                    onClick={() => (slashPickerOpen ? setSlashPickerOpen(false) : openSlashPicker())}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-2.5 py-1 text-xs font-medium text-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.messenger.attachLinkBtn}
                  </button>
                </div>
                {slashPickerOpen && (
                  <div className="pb-1">
                    <SlashEntityPicker
                      t={t}
                      locale={locale}
                      documents={documents}
                      scheduleEvents={scheduleEvents}
                      invoices={invoices}
                      onSelect={(ref) => {
                        editorRef.current?.insertHtml(buildEntityLinkHtml(ref));
                        setSlashPickerOpen(false);
                      }}
                      onClose={() => setSlashPickerOpen(false)}
                    />
                  </div>
                )}
                <TiptapWordProcessor
                  ref={editorRef}
                  value={editor.bodyHtml}
                  onChange={(bodyHtml) => setEditor((current) => current ? { ...current, bodyHtml } : current)}
                  onSlashTrigger={openSlashPicker}
                  placeholder={t.announcements.contentLabel}
                  fontStyle="sans"
                  colorLabels={t.composer}
                  tableLabels={t.composer.table}
                  listLabels={t.composer.list}
                />
              </div>
              <div
                className={`grid gap-3 md:grid-cols-3 ${
                  editor.audienceScope === 'groups' ? 'lg:grid-cols-4' : ''
                }`}
              >
                <label className="space-y-1.5">
                  <span className="block text-sm font-semibold">{t.announcements.audienceLabel}</span>
                  <select
                    value={editor.audienceScope}
                    onChange={(event) =>
                      setEditor({
                        ...editor,
                        audienceScope: event.target.value as AnnouncementInput['audienceScope'],
                        ...(event.target.value === 'organization' ? { groupCodes: [] } : {}),
                      })
                    }
                    className="h-10 min-h-10 w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2"
                  >
                    <option value="organization">{t.announcements.organization}</option>
                    <option value="groups">{t.announcements.groups}</option>
                  </select>
                </label>
                {editor.audienceScope === 'groups' && (
                  <MultiSelectDropdown
                    label={t.announcements.groupLabel}
                    allLabel={t.announcements.groupPlaceholder}
                    options={groups.map((group) => ({ value: group.code, label: group.name }))}
                    selected={editor.groupCodes}
                    onChange={(groupCodes) => setEditor({ ...editor, groupCodes })}
                  />
                )}
                <label className="space-y-1.5">
                  <span className="block text-sm font-semibold">{t.announcements.priorityLabel}</span>
                  <select
                    value={editor.priority}
                    onChange={(event) => setEditor({ ...editor, priority: event.target.value as AnnouncementInput['priority'] })}
                    className="h-10 min-h-10 w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2"
                  >
                    <option value="normal">{t.announcements.normal}</option>
                    <option value="important">{t.announcements.important}</option>
                    <option value="urgent">{t.announcements.urgent}</option>
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="block text-sm font-semibold">{t.announcements.statusLabel}</span>
                  <select
                    value={editor.status}
                    onChange={(event) => setEditor({ ...editor, status: event.target.value as AnnouncementInput['status'] })}
                    className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2.5"
                  >
                    <option value="draft">{t.announcements.draft}</option>
                    <option value="published">{t.announcements.publish}</option>
                    <option value="archived">{t.announcements.archive}</option>
                  </select>
                </label>
              </div>
              <fieldset className="grid gap-4 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-semibold">{t.announcements.scheduleLabel}</legend>
                <label className="space-y-1.5">
                  <span className="block text-xs text-[var(--kcn-text-muted)]">{t.announcements.publishAt}</span>
                  <input
                    type="datetime-local"
                    value={toDateTimeLocal(editor.publishAt)}
                    onChange={(event) => setEditor({ ...editor, publishAt: fromDateTimeLocal(event.target.value) })}
                    className="h-10 min-h-10 w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="block text-xs text-[var(--kcn-text-muted)]">{t.announcements.expiresAt}</span>
                  <input
                    type="datetime-local"
                    value={toDateTimeLocal(editor.expiresAt)}
                    onChange={(event) => setEditor({ ...editor, expiresAt: fromDateTimeLocal(event.target.value) })}
                    className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2"
                  />
                </label>
              </fieldset>
              {error && <p role="alert" className="text-sm text-[var(--kcn-danger)]">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--kcn-border)] px-5 py-4">
              <button type="button" disabled={busy} onClick={() => setEditor(null)} className="rounded-lg border border-[var(--kcn-border-strong)] px-4 py-2 text-sm">
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveEditor()}
                className="rounded-lg bg-[var(--kcn-accent)] px-4 py-2 text-sm font-semibold text-[var(--kcn-accent-fg)] disabled:opacity-50"
              >
                {busy ? t.common.loading : editor.status === 'published' ? t.announcements.publish : t.common.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
