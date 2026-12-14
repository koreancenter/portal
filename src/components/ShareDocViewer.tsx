import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type { DocumentStatus, Locale, ShareLinkPayload, ShareVerificationPayload } from '../types';
import { getFinalApproverStep, isOfficialSealUnlocked } from '../utils/approval';
import { sanitizePdfPathSegment } from '../utils/officialPdf';
import { DOCUMENT_LANGUAGES, getDocumentContent, getDocumentLanguages } from '../utils/documentLanguages';
import {
  downloadPdfBlob,
  downloadPdfFromBase64,
  renderOfficialDocToPdfBase64,
} from '../utils/pdfExport';
import { OfficialDocPaper } from './OfficialDocPaper';
import { ScaledA4Preview } from './ScaledA4Preview';
import { DocumentLanguageSwitcher } from './DocumentLanguageSwitcher';

interface ShareDocViewerProps {
  token: string;
  t: TranslationDict;
  locale: Locale;
  onExit: () => void;
}

export const ShareDocViewer: React.FC<ShareDocViewerProps> = ({ token, t, locale, onExit }) => {
  const [payload, setPayload] = useState<ShareLinkPayload | null>(null);
  const [verification, setVerification] = useState<ShareVerificationPayload | null>(null);
  const [languageChoice, setLanguageChoice] = useState<{ token: string; locale: Locale; selected: Locale } | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [unlockedPasscode, setUnlockedPasscode] = useState<string | undefined>(undefined);
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [loading, setLoading] = useState(true);
  const paperContainerRef = useRef<HTMLDivElement>(null);

  const loadShare = async (code?: string) => {
    setLoading(true);
    setError('');
    setDownloadError('');
    try {
      const data = await apiClient.accessShareLink(token, code);
      if (data.requiresPasscode) {
        setRequiresPasscode(true);
        setPayload(null);
        setVerification(null);
      } else if (data.verificationOnly) {
        setVerification(data);
        setPayload(null);
        setRequiresPasscode(false);
      } else {
        setPayload(data);
        setVerification(null);
        setUnlockedPasscode(code);
        setRequiresPasscode(false);
      }
    } catch (err) {
      const typed = err as Error & { payload?: { requiresPasscode?: boolean } };
      if (typed.payload?.requiresPasscode) {
        setRequiresPasscode(true);
        if (code) setError(typed.message);
      } else {
        setError(typed.message || t.share.expiredOrInvalid);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShare();
  }, [token]);

  const handleCopySha256 = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadOfficialPdf = async () => {
    if (!payload || payload.disableDownload) return;
    setDownloadingPdf(true);
    setDownloadError('');
    const fileName = `${sanitizePdfPathSegment(payload.docNumber, 'official-document')}.pdf`;
    try {
      if (payload.hasArchivedPdf) {
        const blob = await apiClient.downloadSharedOfficialPdf(token, unlockedPasscode);
        downloadPdfBlob(blob, fileName);
      } else {
        const paperEl = paperContainerRef.current?.querySelector('.kcn-printable-doc') as HTMLElement | null;
        if (!paperEl) {
          throw new Error('문서 미리보기 영역을 찾을 수 없습니다.');
        }
        const rendered = await renderOfficialDocToPdfBase64(paperEl, payload.docNumber);
        downloadPdfFromBase64(rendered.base64, rendered.fileName);
      }
    } catch (err) {
      setDownloadError((err as Error).message || '원본 PDF 다운로드에 실패했습니다.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--kcn-bg)] text-[var(--kcn-text)]">
      <header className="border-b border-[var(--kcn-border)] px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={t.share.backToPortal}
            title={t.share.backToPortal}
            onClick={onExit}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {payload && !payload.disableDownload && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloadingPdf}
              aria-label={t.share.downloadOriginalPdfBtn}
              title={t.share.downloadOriginalPdfBtn}
              onClick={handleDownloadOfficialPdf}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
            >
              {downloadingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              aria-label={t.common.print}
              title={t.common.print}
              onClick={() => window.print()}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      <main className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
        {loading ? (
          <p className="text-base text-[var(--kcn-text-muted)] py-12 text-center">{t.common.loading}</p>
        ) : requiresPasscode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadShare(passcode);
            }}
            className="max-w-md mx-auto mt-10 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-7 sm:p-8 space-y-5"
          >
            <div className="flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-[var(--kcn-accent)]" />
              <h1 className="text-xl font-bold">{t.share.heading}</h1>
            </div>
            <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--kcn-text-muted)]">
              {t.share.passcodePrompt}
            </p>
            <div>
              <label
                htmlFor="share-unlock-pw"
                className="block text-sm font-semibold text-[var(--kcn-text)] mb-2"
              >
                {t.share.passcodeLabel}
              </label>
              <div className="relative">
                <input
                  id="share-unlock-pw"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-4 pr-12 py-3 text-base text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  aria-label={showPasscode ? t.auth.hidePassword : t.auth.showPassword}
                  aria-pressed={showPasscode}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)] transition-colors cursor-pointer"
                >
                  {showPasscode ? (
                    <EyeOff className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-5 h-5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="w-full rounded-lg bg-[var(--kcn-accent)] py-3 text-base font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer"
            >
              {t.share.unlockBtn}
            </button>
          </form>
        ) : verification ? (
          <section className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-6 space-y-3">
            <h1 className="text-xl font-bold">{t.share.verificationOnlyHeading}</h1>
            <p>{t.paper.docNumber}: {verification.docNumber}</p>
            <p>{t.share.verificationStatus}: {verification.status}</p>
            {verification.issuedAt && <p>{t.paper.issuedDate}: {verification.issuedAt.slice(0, 10)}</p>}
          </section>
        ) : payload ? (
          (() => {
            const finalApprover = getFinalApproverStep(payload.approvalSteps);
            const resolvedStatus: DocumentStatus | undefined =
              payload.status ?? (finalApprover ? 'approved' : undefined);
            const isVerifiedOfficial = isOfficialSealUnlocked(resolvedStatus);
            const resolvedVerificationToken = payload.verificationToken || payload.token;
            const languages = getDocumentLanguages(payload);
            const selectedLanguage = languageChoice?.token === token && languageChoice.locale === locale && languages.translations[languageChoice.selected]
              ? languageChoice.selected
              : languages.translations[locale] ? locale : languages.defaultLang;
            const content = getDocumentContent(payload, selectedLanguage);
            const paperProps = {
              docNumber: payload.docNumber,
              title: payload.title,
              senderName: payload.senderName,
              senderOrg: payload.senderOrg,
              recipientName: payload.recipientName,
              recipientOrg: payload.recipientOrg,
              ccLine: payload.ccLine,
              issuedAt: payload.issuedAt,
              securityLevel: payload.securityLevel,
              bodyHtml: payload.bodyHtml,
              design: {
                ...payload.design,
                watermarkText:
                  payload.design.watermarkText ||
                  (payload.disableDownload ? `CONTROLLED · ${payload.docNumber}` : ''),
              },
              approvalSteps: payload.approvalSteps,
              disableCopy: payload.disableDownload,
              documentStatus: resolvedStatus,
              verificationToken: resolvedVerificationToken,
            };

            return (
              <>
                {isVerifiedOfficial && (
                  <section
                    aria-label={t.paper.verifiedOfficial}
                    className="rounded-xl border border-[var(--kcn-ok)]/50 bg-[var(--kcn-surface)] px-4 sm:px-5 py-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 text-[var(--kcn-ok)] font-bold text-sm sm:text-base">
                        <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>{t.paper.verifiedOfficial}</span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-muted)]">
                        {t.paper.expires} {payload.expiresAt.slice(0, 10)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--kcn-border)] text-xs sm:text-sm">
                      <div>
                        <div className="text-[11px] text-[var(--kcn-text-muted)]">{t.paper.docNumber}</div>
                        <div className="font-mono font-semibold tabular-nums text-[var(--kcn-text)] mt-0.5">
                          {payload.docNumber}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[var(--kcn-text-muted)]">{t.paper.issuedDate}</div>
                        <div className="font-mono font-semibold tabular-nums text-[var(--kcn-text)] mt-0.5">
                          {(payload.issuedAt || '').slice(0, 10) || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[var(--kcn-text-muted)]">{t.paper.finalApprover}</div>
                        <div className="font-semibold text-[var(--kcn-text)] mt-0.5">
                          {finalApprover ? (
                            <>
                              {finalApprover.approverName} ({finalApprover.roleLabel})
                              {finalApprover.actedAt && (
                                <span className="block font-mono text-[11px] font-normal tabular-nums text-[var(--kcn-text-muted)]">
                                  {finalApprover.actedAt.slice(0, 16).replace('T', ' ')}
                                </span>
                              )}
                            </>
                          ) : (
                            payload.senderName
                          )}
                        </div>
                      </div>
                    </div>

                    {payload.officialPdfSha256 && (
                      <div className="pt-2 border-t border-[var(--kcn-border)] flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] text-[var(--kcn-text-muted)]">
                            {t.share.pdfFingerprintLabel}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--kcn-text)] break-all mt-0.5">
                            {payload.officialPdfSha256}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={copiedHash ? t.common.copied : t.common.copy}
                          title={copiedHash ? t.common.copied : t.common.copy}
                          onClick={() => handleCopySha256(payload.officialPdfSha256!)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
                        >
                          {copiedHash ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    )}
                  </section>
                )}

                {downloadError && (
                  <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                    {downloadError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--kcn-text-muted)]">
                  <span>{t.share.protectedNotice}</span>
                  {!isVerifiedOfficial && (
                    <span className="font-mono tabular-nums">
                      {t.paper.expires} {payload.expiresAt.slice(0, 10)}
                    </span>
                  )}
                </div>

                <p className="text-xs text-[var(--kcn-text-muted)]">{t.paper.previewNote}</p>
                <DocumentLanguageSwitcher
                  label={t.paper.languageSelection}
                  languages={DOCUMENT_LANGUAGES.filter((lang) => Boolean(languages.translations[lang]))}
                  selected={selectedLanguage}
                  onSelect={(selected) => setLanguageChoice({ token, locale, selected })}
                />
                <ScaledA4Preview>
                  <OfficialDocPaper {...paperProps} title={content.title} bodyHtml={content.bodyHtml} contentLanguage={selectedLanguage} paper={t.paper} />
                </ScaledA4Preview>
                {!payload.hasArchivedPdf && !payload.disableDownload && (
                  <div
                    ref={paperContainerRef}
                    aria-hidden="true"
                    className="fixed left-[-10000px] top-0 w-[794px] bg-white pointer-events-none print:hidden"
                  >
                    <OfficialDocPaper {...paperProps} contentLanguage={languages.defaultLang} />
                  </div>
                )}
              </>
            );
          })()
        ) : (
          <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-8 text-center text-base text-[var(--kcn-danger)]">
            {error || t.share.expiredOrInvalid}
          </div>
        )}
      </main>
    </div>
  );
};
