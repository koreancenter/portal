import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Download,
  Edit3,
  History,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  AuthUser,
  DocumentDirection,
  DocumentStatus,
  GroupMembership,
  Locale,
  Member,
  OfficialDocument,
  SecurityLevel,
} from '../types';
import {
  extractVerificationToken,
  getActiveApprovalStep,
  isDocumentEditable,
  isOfficialSealUnlocked,
} from '../utils/approval';
import { toggleDocumentSelection, toggleSelectAllVisible } from '../utils/docBulk';
import { getDocumentStatusLabel, getSecurityLevelLabel } from '../utils/docLabels';
import { collectAvailableTags, filterDocuments } from '../utils/docNumber';
import { DOCUMENT_LANGUAGES, getDocumentContent, getDocumentLanguages } from '../utils/documentLanguages';
import { sanitizePdfPathSegment } from '../utils/officialPdf';
import { canMutateDocument } from '../utils/groupPermissions';
import {
  downloadPdfBlob,
  downloadPdfFromBase64,
  renderOfficialDocToPdfBase64,
  type RenderedOfficialPdf,
} from '../utils/pdfExport';
import { DocumentApprovalPanel } from './DocumentApprovalPanel';
import { DocumentDispatchPanel, type DispatchActionResult } from './DocumentDispatchPanel';
import { DocumentReviewPanel } from './DocumentReviewPanel';
import { DocumentLanguageSwitcher } from './DocumentLanguageSwitcher';
import { OfficialDocPaper } from './OfficialDocPaper';
import { VersionHistorySidebar } from './VersionHistorySidebar';

interface DocumentsViewProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  groupMemberships: GroupMembership[];
  members: Member[];
  documents: OfficialDocument[];
  selectedDocId: string | null;
  onSelectDoc: (id: string) => void;
  onEditInComposer: (doc: OfficialDocument) => void;
  onApprovalAction: (docId: string, decision: 'approved' | 'rejected', comment: string) => Promise<void>;
  onDispatch: (
    docId: string,
    payload:
      | { channel: 'email'; target: string }
      | { channel: 'portal'; target: string }
      | { channel: 'share_link'; passcode?: string; expireDays: number; disableDownload: boolean }
  ) => Promise<DispatchActionResult>;
  onUploadAttachment: (doc: OfficialDocument, file: File) => Promise<void>;
  onOpenSharePreview: (token: string) => void;
  onRevertVersion: (docId: string, versionId: string) => Promise<void>;
  onBulkAction: (ids: string[], action: 'archive' | 'delete') => Promise<void>;
  onDocumentUpdated: (document: OfficialDocument) => void;
  onRefreshNotifications: () => Promise<void>;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  t,
  locale,
  currentUser,
  groupMemberships,
  members,
  documents,
  selectedDocId,
  onSelectDoc,
  onEditInComposer,
  onApprovalAction,
  onDispatch,
  onUploadAttachment,
  onOpenSharePreview,
  onRevertVersion,
  onBulkAction,
  onDocumentUpdated,
  onRefreshNotifications,
}) => {
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<DocumentDirection | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | 'all'>('all');
  const [securityFilter, setSecurityFilter] = useState<SecurityLevel | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [detailTab, setDetailTab] = useState<'paper' | 'approval' | 'dispatch' | 'review'>('paper');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);
  const [languageChoice, setLanguageChoice] = useState<{ key: string; locale: Locale; selected: Locale } | null>(null);
  const [versionNotice, setVersionNotice] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkNotice, setBulkNotice] = useState('');
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const detailSectionRef = useRef<HTMLElement>(null);
  const pdfCaptureHostRef = useRef<HTMLDivElement>(null);

  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfCaptureDoc, setPdfCaptureDoc] = useState<OfficialDocument | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const captureOfficialPdf = useCallback(async (doc: OfficialDocument): Promise<RenderedOfficialPdf> => {
    setPdfCaptureDoc(doc);
    try {
      // Wait for React to commit the off-screen A4 paper and layout to settle
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      const paperEl = pdfCaptureHostRef.current?.querySelector('.kcn-printable-doc') as HTMLElement | null;
      if (!paperEl) {
        throw new Error('PDF 변환 대상 공문 레이아웃을 준비하지 못했습니다.');
      }
      return await renderOfficialDocToPdfBase64(paperEl, doc.docNumber);
    } finally {
      setPdfCaptureDoc(null);
    }
  }, []);

  const handleDownloadActivePdf = useCallback(
    async (doc: OfficialDocument) => {
      setDownloadingPdf(true);
      setActionError('');
      const fileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
      try {
        if (doc.officialPdfKey) {
          const blob = await apiClient.downloadOfficialPdf(doc.id);
          downloadPdfBlob(blob, fileName);
          return;
        }
        const rendered = await captureOfficialPdf(doc);
        downloadPdfFromBase64(rendered.base64, rendered.fileName);
      } catch (err) {
        setActionError((err as Error).message || 'PDF 생성에 실패했습니다.');
      } finally {
        setDownloadingPdf(false);
      }
    },
    [captureOfficialPdf]
  );

  const canWriteDocs = currentUser.role === 'admin' || groupMemberships.some(
    (membership) => membership.groupRole === 'author' || membership.groupRole === 'group_admin'
  );

  const availableTags = useMemo(() => collectAvailableTags(documents), [documents]);

  const filtered = useMemo(
    () =>
      filterDocuments(documents, {
        query,
        direction,
        status: statusFilter,
        securityLevel: securityFilter,
        tag: tagFilter,
      }),
    [documents, query, direction, statusFilter, securityFilter, tagFilter]
  );

  const activeDoc =
    documents.find((d) => d.id === selectedDocId) ?? filtered[0] ?? null;

  const visibleIds = useMemo(() => filtered.filter((doc) => canMutateDocument(currentUser, groupMemberships, doc)).map((d) => d.id),
    [filtered, currentUser, groupMemberships]);
  const selectedVisibleCount = useMemo(
    () => visibleIds.filter((id) => selectedIds.includes(id)).length,
    [visibleIds, selectedIds]
  );
  const allVisibleSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  // Prune any selected IDs that no longer exist in the document list
  useEffect(() => {
    const existing = new Set(documents.map((d) => d.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => existing.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [documents]);

  useEffect(() => {
    if (!showBulkDeleteModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setShowBulkDeleteModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showBulkDeleteModal, busy]);

  useEffect(() => {
    setPreviewVersionId(null);
    setVersionNotice('');
  }, [activeDoc?.id]);

  const selectedDocuments = useMemo(
    () => documents.filter((d) => selectedIds.includes(d.id)),
    [documents, selectedIds]
  );

  const handleBulkArchive = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setActionError('');
    setBulkNotice('');
    try {
      await onBulkAction(selectedIds, 'archive');
      setSelectedIds([]);
      setBulkNotice(t.documents.bulkArchivedNotice);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bulk archive failed');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setActionError('');
    setBulkNotice('');
    try {
      await onBulkAction(selectedIds, 'delete');
      setSelectedIds([]);
      setShowBulkDeleteModal(false);
      setBulkNotice(t.documents.bulkDeletedNotice);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBusy(false);
    }
  };

  const previewVersion = useMemo(() => {
    if (!activeDoc || !previewVersionId) return null;
    return activeDoc.versions?.find((v) => v.id === previewVersionId) ?? null;
  }, [activeDoc, previewVersionId]);
  const previewDocument = previewVersion ?? activeDoc;
  const previewLanguages = previewDocument ? getDocumentLanguages(previewDocument) : null;
  const previewKey = `${activeDoc?.id ?? ''}:${previewVersion?.id ?? ''}`;
  const selectedLanguage = previewLanguages
    ? (languageChoice?.key === previewKey && languageChoice.locale === locale && previewLanguages.translations[languageChoice.selected]
      ? languageChoice.selected
      : previewLanguages.translations[locale] ? locale : previewLanguages.defaultLang)
    : locale;
  const previewContent = previewDocument ? getDocumentContent(previewDocument, selectedLanguage) : null;

  const handleRevertSelectedVersion = async (versionId: string) => {
    if (!activeDoc) return;
    setBusy(true);
    setActionError('');
    try {
      await onRevertVersion(activeDoc.id, versionId);
      setPreviewVersionId(null);
      setVersionNotice(t.documents.versionRevertedNotice);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Revert failed');
    } finally {
      setBusy(false);
    }
  };

  const activeApprovalStep = activeDoc ? getActiveApprovalStep(activeDoc.approvalSteps) : null;
  const canActApproval =
    Boolean(activeApprovalStep) &&
    (currentUser.role === 'admin' || (activeApprovalStep?.approverId === currentUser.id &&
      groupMemberships.some((membership) => membership.groupCode === activeDoc?.branchCode && membership.groupRole === 'approver')));

  const handleApproval = async (
    decision: 'approved' | 'rejected',
    comment: string
  ): Promise<boolean> => {
    if (!activeDoc) return false;
    setActionError('');
    if (decision === 'rejected' && !comment.trim()) {
      setActionError('반려 시 사유를 입력해 주세요.');
      return false;
    }
    setBusy(true);
    try {
      await onApprovalAction(activeDoc.id, decision, comment);
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="border-b border-[var(--kcn-border-strong)] pb-4 sm:pb-5">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--kcn-text)]">{t.documents.title}</h1>
      </div>

      {/* Search & Segmented Filters */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
        <div className="relative w-full sm:flex-1 sm:min-w-[240px]">
          <Search
            className="w-4 h-4 text-[var(--kcn-text-subtle)] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label={t.common.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.common.searchPlaceholder}
            className="w-full min-h-[44px] rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] pl-10 pr-4 py-2.5 text-base sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-1 w-full sm:w-auto">
          {(['all', 'outbound', 'inbound'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => setDirection(dir)}
              className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                direction === dir
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {dir === 'all'
                ? t.documents.dirAll
                : dir === 'outbound'
                ? t.documents.dirOutbound
                : t.documents.dirInbound}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DocumentStatus | 'all')}
            className="min-h-[44px] sm:min-h-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            <option value="all">{t.common.all}</option>
            <option value="draft">{t.documents.statusDraft}</option>
            <option value="pending_approval">{t.documents.statusPending}</option>
            <option value="approved">{t.documents.statusApproved}</option>
            <option value="rejected">{t.documents.statusRejected}</option>
            <option value="sent">{t.documents.statusSent}</option>
            <option value="received">{t.documents.statusReceived}</option>
            <option value="archived">{t.documents.statusArchived}</option>
          </select>

          <select
            aria-label="Filter security classification"
            value={securityFilter}
            onChange={(e) => setSecurityFilter(e.target.value as SecurityLevel | 'all')}
            className="min-h-[44px] sm:min-h-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            <option value="all">{t.composer.securityLevel}: {t.common.all}</option>
            <option value="public">{t.documents.secPublic}</option>
            <option value="internal">{t.documents.secInternal}</option>
            <option value="confidential">{t.documents.secConfidential}</option>
            <option value="restricted">{t.documents.secRestricted}</option>
          </select>

          <select
            aria-label="Filter tag"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="col-span-2 sm:col-span-1 min-h-[44px] sm:min-h-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            <option value="all">{t.documents.tagFilterAll}</option>
            {availableTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>
        </div>
      </div>

      {bulkNotice && (
        <p role="status" className="text-sm font-medium text-[var(--kcn-ok)]">
          {bulkNotice}
        </p>
      )}

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Document List */}
        <section
          aria-label="Official documents list"
          className="xl:col-span-4 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] max-h-[780px] flex flex-col overflow-hidden"
        >
          {/* Multi-Select Header & Bulk Action Bar */}
          {canWriteDocs && (
            <div className="px-4 py-3 border-b border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)]/70 flex items-center justify-between gap-2 shrink-0">
              <label className="inline-flex items-center gap-2.5 text-sm text-[var(--kcn-text-muted)] cursor-pointer select-none min-w-0">
                <input
                  ref={selectAllCheckboxRef}
                  type="checkbox"
                  aria-label={t.documents.selectAllVisible}
                  disabled={visibleIds.length === 0}
                  checked={allVisibleSelected}
                  onChange={() => setSelectedIds((prev) => toggleSelectAllVisible(prev, visibleIds))}
                  className="w-4 h-4 rounded border-[var(--kcn-border-strong)] accent-[var(--kcn-accent)] cursor-pointer"
                />
                <span className="truncate font-medium">
                  {selectedIds.length > 0 ? (
                    <span className="font-mono tabular-nums text-[var(--kcn-text)] font-semibold">
                      {selectedIds.length} {t.documents.selectedCountSuffix}
                    </span>
                  ) : (
                    t.documents.selectAllVisible
                  )}
                </span>
              </label>

              {selectedIds.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={t.documents.bulkArchiveBtn}
                    title={t.documents.bulkArchiveBtn}
                    onClick={handleBulkArchive}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-accent)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Archive className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {currentUser.role === 'admin' && <button
                    type="button"
                    disabled={busy}
                    aria-label={t.documents.bulkDeleteBtn}
                    title={t.documents.bulkDeleteBtn}
                    onClick={() => setShowBulkDeleteModal(true)}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-danger)]/60 bg-[var(--kcn-surface)] text-[var(--kcn-danger)] hover:border-[var(--kcn-danger)] hover:bg-[var(--kcn-danger)]/10 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>}
                </div>
              )}
            </div>
          )}

          <div className="divide-y divide-[var(--kcn-border)] overflow-y-auto flex-1">
            {filtered.length === 0 ? (
              <p className="p-8 text-sm text-[var(--kcn-text-muted)] text-center">{t.common.empty}</p>
            ) : (
              filtered.map((doc) => {
                const selected = activeDoc?.id === doc.id;
                const checked = selectedIds.includes(doc.id);
                return (
                  <div
                    key={doc.id}
                    className={`flex items-start gap-3 px-4 py-4 transition-colors ${
                      selected
                        ? 'bg-[var(--kcn-accent-soft)]'
                        : checked
                        ? 'bg-[var(--kcn-surface-alt)]/70'
                        : 'hover:bg-[var(--kcn-surface-alt)]'
                    }`}
                  >
                    {canMutateDocument(currentUser, groupMemberships, doc) && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${doc.docNumber}`}
                        checked={checked}
                        onChange={() => {
                          setBulkNotice('');
                          setSelectedIds((prev) => toggleDocumentSelection(prev, doc.id));
                        }}
                        className="mt-1 w-4 h-4 shrink-0 rounded border-[var(--kcn-border-strong)] accent-[var(--kcn-accent)] cursor-pointer"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDoc(doc.id);
                        if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                          window.requestAnimationFrame(() => {
                            detailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          });
                        }
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[var(--kcn-text-muted)]">
                        <span>{doc.docNumber}</span>
                        <span>{doc.updatedAt.slice(0, 10)}</span>
                      </div>
                      <div className="mt-1.5 text-[15px] font-semibold text-[var(--kcn-text)] leading-snug line-clamp-2">
                        {doc.title}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--kcn-text-muted)]">
                        <span>{doc.direction === 'outbound' ? t.documents.dirOutbound : t.documents.dirInbound}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            doc.status === 'pending_approval'
                              ? 'text-[var(--kcn-warn)] font-semibold'
                              : doc.status === 'rejected'
                              ? 'text-[var(--kcn-danger)] font-semibold'
                              : doc.status === 'approved' || doc.status === 'sent'
                              ? 'text-[var(--kcn-ok)] font-semibold'
                              : doc.status === 'archived'
                              ? 'text-[var(--kcn-text-subtle)] font-medium'
                              : ''
                          }
                        >
                          {getDocumentStatusLabel(doc.status, t)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getSecurityLevelLabel(doc.securityLevel, t)}</span>
                      </div>
                      {doc.tags && doc.tags.length > 0 && (
                        <div className="mt-1.5 text-xs font-mono text-[var(--kcn-text-subtle)] truncate">
                          {doc.tags.map((tag) => `#${tag}`).join(' · ')}
                        </div>
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Active Document Inspector */}
        <section ref={detailSectionRef} className="xl:col-span-8 space-y-5 scroll-mt-16">
          {!activeDoc ? (
            <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-12 text-center text-base text-[var(--kcn-text-muted)]">
              {t.documents.selectPrompt}
            </div>
          ) : (
            <>
              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 sm:px-4 py-3 sm:py-3.5">
                <div className="flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] p-1 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setDetailTab('paper')}
                    className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailTab === 'paper'
                        ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                        : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {t.composer.tabPreview}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('approval')}
                    className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailTab === 'approval'
                        ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                        : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {t.documents.approvalTitle} ({activeDoc.approvalSteps.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('dispatch')}
                    className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailTab === 'dispatch'
                        ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                        : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {t.documents.dispatchTitle} ({activeDoc.dispatches.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('review')}
                    className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailTab === 'review'
                        ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                        : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {t.documents.reviewTab}
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-expanded={historyOpen}
                    aria-label={`${t.documents.versionHistory} (${activeDoc.versions?.length ?? 0})`}
                    title={`${t.documents.versionHistory} (${activeDoc.versions?.length ?? 0})`}
                    onClick={() => setHistoryOpen((prev) => !prev)}
                    className={`inline-flex items-center justify-center rounded-lg border w-10 h-10 sm:w-9 sm:h-9 transition-colors shrink-0 cursor-pointer ${
                      historyOpen
                        ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                        : 'border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)]'
                    }`}
                  >
                    <History className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {canMutateDocument(currentUser, groupMemberships, activeDoc) && (
                    <button
                      type="button"
                      disabled={!isDocumentEditable(activeDoc.status)}
                      aria-label={
                        isDocumentEditable(activeDoc.status)
                          ? t.documents.editInComposer
                          : '결재 상신·완료된 공문은 수정할 수 없습니다'
                      }
                      title={
                        isDocumentEditable(activeDoc.status)
                          ? t.documents.editInComposer
                          : '결재 상신·완료된 공문은 수정할 수 없습니다'
                      }
                      onClick={() => onEditInComposer(activeDoc)}
                      className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:border-[var(--kcn-border-strong)] transition-colors shrink-0 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {isOfficialSealUnlocked(activeDoc.status) && (
                    <button
                      type="button"
                      disabled={downloadingPdf || busy}
                      aria-label={downloadingPdf ? t.documents.generatingPdfBtn : t.documents.downloadPdfBtn}
                      title={downloadingPdf ? t.documents.generatingPdfBtn : t.documents.downloadPdfBtn}
                      onClick={() => handleDownloadActivePdf(activeDoc)}
                      className="inline-flex items-center justify-center rounded-lg bg-[var(--kcn-accent)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                    >
                      {downloadingPdf ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t.common.print}
                    title={t.common.print}
                    onClick={() => window.print()}
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors shrink-0 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {versionNotice && (
                <p role="status" className="text-sm font-medium text-[var(--kcn-ok)]">
                  {versionNotice}
                </p>
              )}

              {/* Content + Optional Version History Sidebar */}
              <div className="flex flex-col xl:flex-row gap-5 items-start">
                <div className="flex-1 min-w-0 w-full space-y-5">
                  {/* Historical Version Preview Banner */}
                  {previewVersion && (
                    <div
                      role="region"
                      aria-label={t.documents.versionViewingBanner}
                      className="rounded-xl border border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="text-sm space-y-1">
                        <div className="font-bold text-[var(--kcn-text)]">
                          <span className="font-mono tabular-nums mr-1.5">
                            v{previewVersion.versionNumber}
                          </span>
                          · {t.documents.versionViewingBanner}
                        </div>
                        <div className="text-xs text-[var(--kcn-text-muted)] font-mono tabular-nums">
                          {previewVersion.savedBy} · {previewVersion.savedAt.slice(0, 16).replace('T', ' ')} · {previewVersion.changeSummary}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewVersionId(null)}
                          className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3.5 py-2 text-sm font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {t.documents.versionBackToCurrent}
                        </button>
                        {canMutateDocument(currentUser, groupMemberships, activeDoc) && isDocumentEditable(activeDoc.status) && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={t.documents.versionRevertBtn}
                            title={t.documents.versionRevertBtn}
                            onClick={() => handleRevertSelectedVersion(previewVersion.id)}
                            className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                          >
                            <RotateCcw className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Tab 1: Official A4 Document Paper */}
                  {detailTab === 'paper' && (
                    <>
                      <p className="text-xs text-[var(--kcn-text-muted)]">{t.paper.previewNote}</p>
                      {previewLanguages && (
                        <DocumentLanguageSwitcher
                          label={t.paper.languageSelection}
                          languages={DOCUMENT_LANGUAGES.filter((lang) => Boolean(previewLanguages.translations[lang]))}
                          selected={selectedLanguage}
                          onSelect={(selected) => setLanguageChoice({ key: previewKey, locale, selected })}
                        />
                      )}
                      <OfficialDocPaper
                        paper={t.paper}
                        contentLanguage={selectedLanguage}
                        docNumber={previewVersion?.docNumber ?? activeDoc.docNumber}
                        title={previewContent?.title ?? activeDoc.title}
                        senderName={previewVersion?.senderName ?? activeDoc.senderName}
                        senderOrg={previewVersion?.senderOrg ?? activeDoc.senderOrg}
                        recipientName={previewVersion?.recipientName ?? activeDoc.recipientName}
                        recipientOrg={previewVersion?.recipientOrg ?? activeDoc.recipientOrg}
                        ccLine={previewVersion?.ccLine ?? activeDoc.ccLine}
                        issuedAt={
                          previewVersion
                            ? previewVersion.savedAt
                            : activeDoc.issuedAt || activeDoc.updatedAt
                        }
                        securityLevel={previewVersion?.securityLevel ?? activeDoc.securityLevel}
                        bodyHtml={previewContent?.bodyHtml ?? activeDoc.bodyHtml}
                        design={previewVersion?.design ?? activeDoc.design}
                        approvalSteps={activeDoc.approvalSteps}
                        documentStatus={previewVersion?.status ?? activeDoc.status}
                        verificationToken={
                          previewVersion
                            ? undefined
                            : extractVerificationToken(activeDoc.dispatches, activeDoc.verificationToken)
                        }
                      />
                    </>
                  )}

                  {/* Tab 2: Electronic Approval Chain */}
                  {detailTab === 'approval' && (
                    <DocumentApprovalPanel
                      t={t}
                      document={activeDoc}
                      activeApprovalStep={activeApprovalStep}
                      canActApproval={canActApproval}
                      busy={busy}
                      actionError={actionError}
                      onSubmitApproval={handleApproval}
                    />
                  )}

                  {/* Tab 3: Security, Distribution (Portal / Email / Secure Link) & R2 Attachments */}
                  {detailTab === 'dispatch' && (
                    <DocumentDispatchPanel
                      t={t}
                      document={activeDoc}
                      canMutate={canMutateDocument(currentUser, groupMemberships, activeDoc)}
                      canAttach={canMutateDocument(currentUser, groupMemberships, activeDoc) && isDocumentEditable(activeDoc.status)}
                      busy={busy}
                      onSetBusy={setBusy}
                      onDispatch={onDispatch}
                      onUploadAttachment={onUploadAttachment}
                      onOpenSharePreview={onOpenSharePreview}
                    />
                  )}
                  {detailTab === 'review' && (
                    <DocumentReviewPanel
                      t={t}
                      document={activeDoc}
                      currentUser={currentUser}
                      groupMemberships={groupMemberships}
                      members={members}
                      onDocumentAccessChanged={onDocumentUpdated}
                      onRefreshNotifications={onRefreshNotifications}
                    />
                  )}
                </div>

                {historyOpen && (
                  <VersionHistorySidebar
                    t={t}
                    document={activeDoc}
                    selectedVersionId={previewVersionId}
                    canRevert={canMutateDocument(currentUser, groupMemberships, activeDoc) && isDocumentEditable(activeDoc.status)}
                    busy={busy}
                    onSelectVersion={(verId) => {
                      setPreviewVersionId(verId);
                      setDetailTab('paper');
                    }}
                    onRevertVersion={handleRevertSelectedVersion}
                    onClose={() => {
                      setHistoryOpen(false);
                      setPreviewVersionId(null);
                    }}
                  />
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Bulk Delete Confirmation Modal */}
      {showBulkDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.documents.bulkDeleteModalTitle}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md h-[min(460px,85vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] shadow-2xl">
            <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--kcn-border-strong)] px-6 py-4">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.documents.bulkDeleteModalTitle}
                </h2>
                <p className="mt-1 font-mono text-sm text-[var(--kcn-text-muted)] tabular-nums">
                  {selectedIds.length} {t.documents.selectedCountSuffix}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label={t.common.close}
                title={t.common.close}
                onClick={() => setShowBulkDeleteModal(false)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4">
              <p className="text-sm leading-relaxed text-[var(--kcn-text-muted)]">
                {t.documents.bulkDeleteConfirmMsg}
              </p>

              <ul className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] divide-y divide-[var(--kcn-border)] text-sm">
                {selectedDocuments.map((doc) => (
                  <li key={doc.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--kcn-text)]">{doc.title}</span>
                    <span className="font-mono text-xs text-[var(--kcn-text-muted)] shrink-0 tabular-nums">
                      {doc.docNumber}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="shrink-0 border-t border-[var(--kcn-border)] px-6 py-4 flex items-center justify-end gap-3 bg-[var(--kcn-surface)]">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowBulkDeleteModal(false)}
                className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-4 py-2 text-sm font-medium text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer whitespace-nowrap"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={busy ? t.common.loading : t.documents.bulkConfirmDeleteBtn}
                title={busy ? t.common.loading : t.documents.bulkConfirmDeleteBtn}
                onClick={handleConfirmBulkDelete}
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--kcn-danger)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
      {/* On-Demand Off-Screen A4 Capture Host (guarantees crisp 794px A4 PDF export from any tab or viewport) */}
      {pdfCaptureDoc && (
        <div
          ref={pdfCaptureHostRef}
          aria-hidden="true"
          className="fixed left-[-10000px] top-0 w-[794px] bg-white pointer-events-none"
        >
          <OfficialDocPaper
            contentLanguage={pdfCaptureDoc.defaultLang ?? 'ko'}
            docNumber={pdfCaptureDoc.docNumber}
            title={pdfCaptureDoc.title}
            senderName={pdfCaptureDoc.senderName}
            senderOrg={pdfCaptureDoc.senderOrg}
            recipientName={pdfCaptureDoc.recipientName}
            recipientOrg={pdfCaptureDoc.recipientOrg}
            ccLine={pdfCaptureDoc.ccLine}
            issuedAt={pdfCaptureDoc.issuedAt || pdfCaptureDoc.updatedAt}
            securityLevel={pdfCaptureDoc.securityLevel}
            bodyHtml={pdfCaptureDoc.bodyHtml}
            design={pdfCaptureDoc.design}
            approvalSteps={pdfCaptureDoc.approvalSteps}
            documentStatus={pdfCaptureDoc.status}
            verificationToken={extractVerificationToken(
              pdfCaptureDoc.dispatches,
              pdfCaptureDoc.verificationToken
            )}
          />
        </div>
      )}
    </div>
  );
};
