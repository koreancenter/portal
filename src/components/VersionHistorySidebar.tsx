import React, { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { DocumentVersion, OfficialDocument } from '../types';
import { computeVersionDiff, createVersionSnapshot } from '../utils/docVersions';

interface VersionHistorySidebarProps {
  t: TranslationDict;
  document: OfficialDocument;
  selectedVersionId: string | null;
  canRevert?: boolean;
  busy: boolean;
  onSelectVersion: (versionId: string | null) => void;
  onRevertVersion: (versionId: string) => Promise<void>;
  onClose: () => void;
}

export const VersionHistorySidebar: React.FC<VersionHistorySidebarProps> = ({
  t,
  document: doc,
  selectedVersionId,
  canRevert = true,
  busy,
  onSelectVersion,
  onRevertVersion,
  onClose,
}) => {
  const [modalVersion, setModalVersion] = useState<DocumentVersion | null>(null);

  useEffect(() => {
    if (!modalVersion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setModalVersion(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalVersion, busy]);

  const rawVersions: DocumentVersion[] =
    doc.versions && doc.versions.length > 0
      ? doc.versions
      : [
          createVersionSnapshot(doc, {
            id: `ver-${doc.id}-v1-baseline`,
            versionNumber: 1,
            savedBy: doc.createdBy,
            savedAt: doc.updatedAt,
            changeSummary: 'Initial draft',
          }),
        ];
  const versions: DocumentVersion[] = [...rawVersions].sort(
    (a, b) => b.versionNumber - a.versionNumber
  );
  const latestVersionId = versions[0]?.id ?? null;

  const modalDiff = modalVersion ? computeVersionDiff(modalVersion, doc) : null;

  const handleConfirmRevert = async () => {
    if (!modalVersion) return;
    await onRevertVersion(modalVersion.id);
    setModalVersion(null);
  };

  return (
    <>
      <aside
        aria-label={t.documents.versionHistory}
        className="w-full xl:w-80 shrink-0 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] flex flex-col max-h-[760px]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--kcn-border)] flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-base font-bold text-[var(--kcn-text)]">
              <History className="w-4 h-4 text-[var(--kcn-accent)] shrink-0" aria-hidden="true" />
              <span className="truncate">{t.documents.versionHistory}</span>
            </div>
            <p className="mt-1 text-xs text-[var(--kcn-text-muted)] leading-snug">
              {t.documents.versionHistorySubtitle}
            </p>
          </div>
          <button
            type="button"
            aria-label={t.common.close}
            onClick={onClose}
            className="p-1 text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Chronological Version List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--kcn-border)]">
          {versions.length === 0 ? (
            <p className="p-5 text-sm text-[var(--kcn-text-muted)]">{t.documents.versionEmpty}</p>
          ) : (
            versions.map((ver) => {
              const isLatest = ver.id === latestVersionId;
              const isViewing =
                selectedVersionId === null ? isLatest : selectedVersionId === ver.id;
              const diff = isLatest ? null : computeVersionDiff(ver, doc);

              return (
                <div
                  key={ver.id}
                  className={`p-4 transition-colors space-y-3 ${
                    isViewing ? 'bg-[var(--kcn-accent-soft)]' : 'hover:bg-[var(--kcn-surface-alt)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectVersion(isLatest ? null : ver.id)}
                    className="w-full text-left space-y-1.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="font-mono font-bold tabular-nums text-[var(--kcn-text)]">
                        v{ver.versionNumber}
                        {isLatest && (
                          <span className="ml-1.5 font-sans font-semibold text-[var(--kcn-accent)]">
                            · {t.documents.versionCurrent}
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-xs text-[var(--kcn-text-subtle)] tabular-nums">
                        {ver.savedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>

                    <div className="text-sm font-semibold text-[var(--kcn-text)] line-clamp-1">
                      {ver.title}
                    </div>

                    <div className="text-xs text-[var(--kcn-text-muted)] flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{ver.savedBy}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ver.changeSummary}</span>
                    </div>

                    {diff && (
                      <div className="pt-0.5 text-xs text-[var(--kcn-text-subtle)]">
                        {diff.changedFields.length === 0
                          ? t.documents.versionNoChanges
                          : `${t.documents.versionDiffLabel}: ${diff.changedFields.join(', ')}`}
                      </div>
                    )}
                  </button>

                  {/* Direct 'Revert to this' action button on every historical version item */}
                  {!isLatest && canRevert && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${t.documents.versionRevertBtn} v${ver.versionNumber}`}
                        title={`${t.documents.versionRevertBtn} v${ver.versionNumber}`}
                        onClick={() => setModalVersion(ver)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-accent)] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Restore Confirmation Modal */}
      {modalVersion && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.documents.versionRevertModalTitle}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <div className="w-full max-w-md h-[min(440px,85vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] shadow-2xl">
            <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--kcn-border)] px-6 py-4">
              <div>
                <h2 className="text-xl font-bold">{t.documents.versionRevertModalTitle}</h2>
                <p className="mt-1 font-mono text-sm text-[var(--kcn-text-muted)] tabular-nums">
                  {doc.docNumber} · v{modalVersion.versionNumber}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                aria-label={t.common.close}
                title={t.common.close}
                onClick={() => setModalVersion(null)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4">
              <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--kcn-text-muted)]">
                {t.documents.versionConfirmRevert}
              </p>

              {/* Target Version Summary */}
              <dl className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-4 space-y-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--kcn-text-muted)] shrink-0">{t.composer.docTitle}</dt>
                  <dd className="font-semibold text-right truncate">{modalVersion.title}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--kcn-text-muted)] shrink-0">Saved</dt>
                  <dd className="font-mono text-[13px] text-right tabular-nums">
                    {modalVersion.savedBy} · {modalVersion.savedAt.slice(0, 16).replace('T', ' ')}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--kcn-text-muted)] shrink-0">{t.documents.versionDiffLabel}</dt>
                  <dd className="font-mono text-[13px] text-right">
                    {modalDiff && modalDiff.changedFields.length > 0
                      ? modalDiff.changedFields.join(', ')
                      : t.documents.versionNoChanges}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="shrink-0 border-t border-[var(--kcn-border)] px-6 py-4 flex items-center justify-end gap-3 bg-[var(--kcn-surface)]">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalVersion(null)}
                className="rounded-lg border border-[var(--kcn-border-strong)] px-4 py-2 text-sm font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer whitespace-nowrap"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={busy ? t.common.loading : t.documents.versionConfirmAction}
                title={busy ? t.common.loading : t.documents.versionConfirmAction}
                onClick={handleConfirmRevert}
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
