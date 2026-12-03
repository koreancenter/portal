import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Link2,
  Loader2,
  Lock,
  Mail,
  Paperclip,
  Send,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type { DispatchRecord, OfficialDocument } from '../types';
import { extractVerificationToken, isDocumentDispatchable } from '../utils/approval';
import { sanitizePdfPathSegment } from '../utils/officialPdf';
import {
  downloadPdfBlob,
  downloadPdfFromBase64,
  type RenderedOfficialPdf,
} from '../utils/pdfExport';

export interface DispatchActionResult {
  document: OfficialDocument;
  dispatch: DispatchRecord;
  officialPdfUrl?: string;
  deliveryMode?: 'resend' | 'simulated';
}

interface DocumentDispatchPanelProps {
  t: TranslationDict;
  document: OfficialDocument;
  canMutate?: boolean;
  busy: boolean;
  onSetBusy: (busy: boolean) => void;
  onCaptureOfficialPdf: () => Promise<RenderedOfficialPdf>;
  onDispatch: (
    docId: string,
    payload:
      | { channel: 'email'; target: string; pdfBase64?: string; pdfSha256?: string }
      | { channel: 'portal'; target: string }
      | { channel: 'share_link'; passcode?: string; expireDays: number; disableDownload: boolean }
  ) => Promise<DispatchActionResult>;
  onUploadAttachment: (doc: OfficialDocument, file: File) => Promise<void>;
  onOpenSharePreview: (token: string) => void;
}

interface EmailDispatchConfirmation {
  target: string;
  fileName: string;
  sha256?: string;
  verificationToken?: string;
  deliveryMode: 'resend' | 'simulated';
  fallbackBase64?: string;
}

export const DocumentDispatchPanel: React.FC<DocumentDispatchPanelProps> = ({
  t,
  document,
  canMutate = true,
  busy,
  onSetBusy,
  onCaptureOfficialPdf,
  onDispatch,
  onUploadAttachment,
  onOpenSharePreview,
}) => {
  const [emailTarget, setEmailTarget] = useState(document.recipientEmail ?? '');
  const [sharePasscode, setSharePasscode] = useState('');
  const [shareExpireDays, setShareExpireDays] = useState(7);
  const [shareDisableDownload, setShareDisableDownload] = useState(true);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [dispatchError, setDispatchError] = useState('');
  const [emailProgress, setEmailProgress] = useState('');
  const [emailConfirmation, setEmailConfirmation] = useState<EmailDispatchConfirmation | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canDispatch = isDocumentDispatchable(document.status);

  useEffect(() => {
    setEmailTarget(document.recipientEmail ?? '');
    setDispatchError('');
    setEmailProgress('');
    setEmailConfirmation(null);
  }, [document.id, document.recipientEmail, document.status]);

  const handleCopyShareUrl = async (token: string) => {
    const url = `${window.location.origin}/#/share/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadArchivedPdf = async (fallbackBase64?: string) => {
    setDownloadingPdf(true);
    setDispatchError('');
    const fileName = `${sanitizePdfPathSegment(document.docNumber, 'official-document')}.pdf`;
    try {
      const blob = await apiClient.downloadOfficialPdf(document.id);
      downloadPdfBlob(blob, fileName);
    } catch (err) {
      if (fallbackBase64) {
        downloadPdfFromBase64(fallbackBase64, fileName);
      } else {
        setDispatchError((err as Error).message || '보관된 PDF 다운로드에 실패했습니다.');
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleEmailDispatch = async () => {
    const target = (emailTarget.trim() || document.recipientEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setDispatchError('유효한 수신 이메일 주소를 입력해 주세요.');
      return;
    }

    setDispatchError('');
    setEmailConfirmation(null);
    setEmailProgress(t.documents.emailGeneratingAndSending);
    onSetBusy(true);
    try {
      const rendered = await onCaptureOfficialPdf();
      const res = await onDispatch(document.id, {
        channel: 'email',
        target,
        pdfBase64: rendered.base64,
        pdfSha256: rendered.sha256Hex,
      });
      const verificationToken = extractVerificationToken(
        res.document.dispatches,
        res.document.verificationToken
      );
      setEmailConfirmation({
        target,
        fileName: res.dispatch.pdfFileName || rendered.fileName,
        sha256: res.document.officialPdfSha256 || res.dispatch.pdfSha256 || rendered.sha256Hex,
        verificationToken,
        deliveryMode: res.deliveryMode || res.dispatch.deliveryMode || 'simulated',
        fallbackBase64: rendered.base64,
      });
    } catch (err) {
      setDispatchError((err as Error).message || '공문 이메일 발송에 실패했습니다.');
    } finally {
      setEmailProgress('');
      onSetBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Direct Portal & Email Dispatch */}
      {canMutate && (
        <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-5">
          <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
            {t.documents.dispatchTitle}
          </h2>
          {!canDispatch && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-[var(--kcn-warn)]/45 bg-[var(--kcn-surface-alt)] px-4 py-3 text-sm text-[var(--kcn-text)]"
            >
              <Lock className="w-4 h-4 mt-0.5 shrink-0 text-[var(--kcn-warn)]" aria-hidden="true" />
              <span>
                최종 전자결재 승인이 완료된 공문만 발송하거나 보안 공유 링크를 생성할 수 있습니다.
              </span>
            </div>
          )}

          {emailProgress && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 rounded-lg border border-[var(--kcn-accent)]/50 bg-[var(--kcn-accent-soft)] px-4 py-3 text-sm font-medium text-[var(--kcn-text)]"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[var(--kcn-accent)]" aria-hidden="true" />
              <span>{emailProgress}</span>
            </div>
          )}

          {emailConfirmation && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-[var(--kcn-ok)]/50 bg-[var(--kcn-surface-alt)] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-sm font-bold text-[var(--kcn-ok)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.documents.emailDispatchedTitle}</span>
                </div>
                <span className="font-mono text-xs text-[var(--kcn-text-muted)]">
                  {emailConfirmation.deliveryMode === 'resend'
                    ? 'Resend API Delivered'
                    : 'delivered (simulated)'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm text-[var(--kcn-text)]">
                <div>
                  <span className="text-[var(--kcn-text-muted)]">수신처: </span>
                  <span className="font-mono">{emailConfirmation.target}</span>
                </div>
                <div>
                  <span className="text-[var(--kcn-text-muted)]">첨부 PDF: </span>
                  <span className="font-mono">{emailConfirmation.fileName}</span>
                </div>
              </div>

              {emailConfirmation.sha256 && (
                <div className="text-[11px] font-mono text-[var(--kcn-text-muted)] break-all">
                  SHA-256: {emailConfirmation.sha256}
                </div>
              )}

              {emailConfirmation.deliveryMode === 'simulated' && (
                <p className="text-xs text-[var(--kcn-text-muted)]">
                  {t.documents.emailSimulatedNotice}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={downloadingPdf}
                  aria-label={t.documents.downloadArchivedPdfBtn}
                  title={t.documents.downloadArchivedPdfBtn}
                  onClick={() => handleDownloadArchivedPdf(emailConfirmation.fallbackBase64)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </button>
                {emailConfirmation.verificationToken && (
                  <>
                    <button
                      type="button"
                      aria-label="QR 원본 진위확인 페이지"
                      title="QR 원본 진위확인 페이지"
                      onClick={() => onOpenSharePreview(emailConfirmation.verificationToken!)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={copiedToken === emailConfirmation.verificationToken ? t.common.copied : t.common.copy}
                      title={copiedToken === emailConfirmation.verificationToken ? t.common.copied : t.common.copy}
                      onClick={() => handleCopyShareUrl(emailConfirmation.verificationToken!)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                    >
                      {copiedToken === emailConfirmation.verificationToken ? (
                        <Check className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Copy className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {dispatchError && (
            <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
              {dispatchError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label
                htmlFor="dispatch-email-input"
                className="block text-sm font-semibold text-[var(--kcn-text)]"
              >
                {t.documents.dispatchEmail}
              </label>
              <div className="flex gap-2">
                <input
                  id="dispatch-email-input"
                  type="email"
                  disabled={!canDispatch || busy}
                  value={emailTarget}
                  onChange={(e) => setEmailTarget(e.target.value)}
                  placeholder={t.documents.emailToPlaceholder}
                  className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] disabled:opacity-50 focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
                <button
                  type="button"
                  disabled={!canDispatch || busy}
                  aria-label={t.documents.dispatchEmail}
                  title={t.documents.dispatchEmail}
                  onClick={handleEmailDispatch}
                  className="inline-flex items-center justify-center w-11 h-[42px] rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                >
                  {emailProgress ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-sm font-semibold text-[var(--kcn-text)]">
                {t.documents.dispatchPortal}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 h-[42px] flex items-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 text-sm text-[var(--kcn-text-muted)] truncate">
                  {document.recipientOrg || 'Portal Members'}
                </div>
                <button
                  type="button"
                  disabled={!canDispatch || busy}
                  aria-label={t.documents.dispatchPortal}
                  title={t.documents.dispatchPortal}
                  onClick={async () => {
                    setDispatchError('');
                    onSetBusy(true);
                    try {
                      await onDispatch(document.id, {
                        channel: 'portal',
                        target: document.recipientOrg || 'Portal Members',
                      });
                    } catch (err) {
                      setDispatchError((err as Error).message || '포털 발송에 실패했습니다.');
                    } finally {
                      onSetBusy(false);
                    }
                  }}
                  className="inline-flex items-center justify-center w-11 h-[42px] rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Secure Share Link Generator */}
          <div className="border-t border-[var(--kcn-border-strong)] pt-5 space-y-3.5">
            <div className="text-sm font-semibold text-[var(--kcn-text)]">
              {t.documents.createShareLink}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <label htmlFor="share-passcode" className="sr-only">
                  {t.documents.sharePasscodePlaceholder}
                </label>
                <input
                  id="share-passcode"
                  type="text"
                  disabled={!canDispatch || busy}
                  value={sharePasscode}
                  onChange={(e) => setSharePasscode(e.target.value)}
                  placeholder={t.documents.sharePasscodePlaceholder}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] disabled:opacity-50 focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
              </div>
              <div className="sm:col-span-3">
                <label
                  htmlFor="share-expire"
                  className="block text-xs font-semibold text-[var(--kcn-text-muted)] mb-1.5"
                >
                  {t.documents.shareExpireDays}
                </label>
                <input
                  id="share-expire"
                  type="number"
                  min={1}
                  max={90}
                  disabled={!canDispatch || busy}
                  value={shareExpireDays}
                  onChange={(e) => setShareExpireDays(Number(e.target.value) || 7)}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm font-mono tabular-nums text-[var(--kcn-text)] disabled:opacity-50 focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
              </div>
              <div className="sm:col-span-3 flex sm:justify-end">
                <button
                  type="button"
                  disabled={!canDispatch || busy}
                  aria-label={t.documents.createShareLink}
                  title={t.documents.createShareLink}
                  onClick={async () => {
                    setDispatchError('');
                    onSetBusy(true);
                    try {
                      await onDispatch(document.id, {
                        channel: 'share_link',
                        passcode: sharePasscode.trim() || undefined,
                        expireDays: shareExpireDays,
                        disableDownload: shareDisableDownload,
                      });
                      setSharePasscode('');
                    } catch (err) {
                      setDispatchError((err as Error).message || '보안 공유 링크 생성에 실패했습니다.');
                    } finally {
                      onSetBusy(false);
                    }
                  }}
                  className="inline-flex items-center justify-center w-full sm:w-11 h-[42px] rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                >
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <label className="inline-flex items-center gap-2.5 text-sm text-[var(--kcn-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={shareDisableDownload}
                onChange={(e) => setShareDisableDownload(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--kcn-border-strong)] accent-[var(--kcn-accent)] cursor-pointer"
              />
              <span>{t.documents.shareDisableDownload}</span>
            </label>
          </div>
        </div>
      )}

      {/* Immutable Archived Official PDF Card */}
      {document.officialPdfKey && (
        <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-2 text-sm font-bold text-[var(--kcn-text)]">
              <FileCheck2 className="w-4 h-4 text-[var(--kcn-ok)] shrink-0" aria-hidden="true" />
              <span>R2 원본 PDF 보관 완료</span>
            </div>
            {document.officialPdfSha256 && (
              <div className="font-mono text-xs text-[var(--kcn-text-muted)] break-all">
                SHA-256: {document.officialPdfSha256}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={downloadingPdf}
            aria-label={t.documents.downloadArchivedPdfBtn}
            title={t.documents.downloadArchivedPdfBtn}
            onClick={() => handleDownloadArchivedPdf()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* R2 Attachments */}
      <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[var(--kcn-text)]">
            {t.documents.attachmentsTitle}
          </h3>
          {canMutate && (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    await onUploadAttachment(document, file);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                aria-label={t.documents.uploadAttachment}
                title={t.documents.uploadAttachment}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer"
              >
                <Paperclip className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        {document.attachments.length === 0 ? (
          <p className="text-sm text-[var(--kcn-text-muted)]">{t.common.empty}</p>
        ) : (
          <ul className="divide-y divide-[var(--kcn-border)] text-sm">
            {document.attachments.map((att) => (
              <li key={att.key} className="py-2.5 flex items-center justify-between gap-3">
                <span className="font-mono text-[var(--kcn-text)] truncate">{att.fileName}</span>
                <span className="font-mono text-xs text-[var(--kcn-text-muted)] tabular-nums shrink-0">
                  {(att.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Distribution Log */}
      <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-[var(--kcn-text)]">
          {t.documents.dispatchHistory}
        </h3>
        {document.dispatches.length === 0 ? (
          <p className="text-sm text-[var(--kcn-text-muted)]">{t.common.empty}</p>
        ) : (
          <ul className="divide-y divide-[var(--kcn-border)] text-sm">
            {document.dispatches.map((d) => (
              <li key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <span className="font-mono font-bold uppercase text-[var(--kcn-text)]">
                    {d.channel === 'verification_qr' ? 'QR VERIFICATION' : d.channel}
                  </span>
                  <span className="mx-2 text-[var(--kcn-text-subtle)]">·</span>
                  <span className="text-[var(--kcn-text)] break-all">{d.target}</span>
                  {d.status === 'delivered (simulated)' && (
                    <span className="ml-2 font-mono text-xs font-semibold text-[var(--kcn-warn)]">
                      [SIMULATED]
                    </span>
                  )}
                  {d.passcodeProtected && (
                    <span className="ml-2 font-mono text-xs font-semibold text-[var(--kcn-warn)]">
                      [PW]
                    </span>
                  )}
                  {d.pdfSha256 && (
                    <div className="mt-1 font-mono text-[11px] text-[var(--kcn-text-subtle)]">
                      PDF SHA-256: {d.pdfSha256.slice(0, 16)}…
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-xs text-[var(--kcn-text-muted)] tabular-nums">
                  <span className="mr-1.5">{d.dispatchedAt.slice(0, 16).replace('T', ' ')}</span>
                  {d.pdfKey && (
                    <button
                      type="button"
                      disabled={downloadingPdf}
                      aria-label={t.documents.downloadArchivedPdfBtn}
                      title={t.documents.downloadArchivedPdfBtn}
                      onClick={() => handleDownloadArchivedPdf()}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {d.shareToken && (
                    <>
                      <button
                        type="button"
                        aria-label={copiedToken === d.shareToken ? t.common.copied : t.common.copy}
                        title={copiedToken === d.shareToken ? t.common.copied : t.common.copy}
                        onClick={() => handleCopyShareUrl(d.shareToken!)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                      >
                        {copiedToken === d.shareToken ? (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={t.documents.openShareLink}
                        title={t.documents.openShareLink}
                        onClick={() => onOpenSharePreview(d.shareToken!)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
