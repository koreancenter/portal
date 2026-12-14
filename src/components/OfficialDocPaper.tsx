import React, { useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { TRANSLATIONS, type TranslationDict } from '../i18n/translations';
import type { ApprovalStep, DocumentDesign, DocumentStatus, Locale, SecurityLevel } from '../types';
import { isOfficialSealUnlocked } from '../utils/approval';
import { sanitizeDocumentHtml } from '../utils/sanitize';
import {
  DocBackgroundLayers,
  DocFooterSection,
  DocLetterhead,
  DocSealStamp,
  getOfficialDocFontClass,
  useOfficialDocFont,
} from './OfficialDocChrome';

interface OfficialDocPaperProps {
  // PDF capture omits this prop to retain the original Korean labels.
  paper?: TranslationDict['paper'];
  docNumber: string;
  title: string;
  senderName: string;
  senderOrg: string;
  recipientName: string;
  recipientOrg: string;
  ccLine?: string;
  issuedAt?: string;
  securityLevel: SecurityLevel;
  bodyHtml: string;
  contentLanguage?: Locale;
  design: DocumentDesign;
  approvalSteps?: ApprovalStep[];
  disableCopy?: boolean;
  documentStatus?: DocumentStatus;
  verificationToken?: string;
  fullPage?: boolean;
}

export const OfficialDocPaper: React.FC<OfficialDocPaperProps> = ({
  paper = TRANSLATIONS.ko.paper,
  docNumber,
  title,
  senderName,
  senderOrg,
  recipientName,
  recipientOrg,
  ccLine,
  issuedAt,
  securityLevel,
  bodyHtml,
  contentLanguage = 'ko',
  design,
  approvalSteps = [],
  disableCopy = false,
  documentStatus,
  verificationToken,
  fullPage = true,
}) => {
  useOfficialDocFont(design.fontStyle);

  const safeHtml = useMemo(() => sanitizeDocumentHtml(bodyHtml || '<p></p>'), [bodyHtml]);
  const fontClass = getOfficialDocFontClass(design.fontStyle);
  const dateDisplay = issuedAt ? issuedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const sealUnlocked = isOfficialSealUnlocked(documentStatus);
  const labelWidth = paper === TRANSLATIONS.ko.paper ? 'w-16' : 'w-24';

  const verificationUrl = useMemo(() => {
    const cleanToken = verificationToken?.trim();
    if (!cleanToken || !sealUnlocked) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/#/share/${encodeURIComponent(cleanToken)}`;
  }, [verificationToken, sealUnlocked]);

  return (
    <article
      className={`kcn-printable-doc ${fullPage ? 'kcn-a4-page' : ''} relative flex flex-col overflow-hidden rounded-md border border-[var(--kcn-paper-border)] bg-[var(--kcn-paper-bg)] text-[var(--kcn-paper-text)] ${fontClass} ${
        fullPage
          ? design.density === 'compact'
            ? 'p-8 text-[13px]'
            : 'p-11 text-[14px]'
          : design.density === 'compact'
          ? 'p-4 sm:p-8 text-[13px]'
          : 'p-5 sm:p-11 text-[14px]'
      } ${disableCopy ? 'select-none' : ''}`}
    >
      <DocBackgroundLayers design={design} />

      <div className="relative z-10 flex flex-1 flex-col gap-6">
        <DocLetterhead
          design={design}
          docNumber={docNumber}
          securityLevel={securityLevel}
          approvalSteps={approvalSteps}
          paper={paper}
        />

        {/* Official Document Metadata Block */}
        <section
          className={`grid ${fullPage ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-x-6 gap-y-2 border-b border-neutral-300 pb-4 text-[13px]`}
        >
          <div className="flex gap-3">
            <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.docNumber}</span>
            <span className="font-mono tabular-nums text-neutral-950 break-all">{docNumber}</span>
          </div>
          <div className="flex gap-3">
            <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.issuedDate}</span>
            <span className="font-mono tabular-nums text-neutral-950">{dateDisplay}</span>
          </div>
          <div className="flex gap-3">
            <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.recipient}</span>
            <span className="text-neutral-950 break-words min-w-0">
              {recipientOrg}
              {recipientName ? ` (${recipientName})` : ''}
            </span>
          </div>
          <div className="flex gap-3">
            <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.securityLevel}</span>
            <span className="font-mono text-xs text-neutral-800">{paper[securityLevel]}</span>
          </div>
          {ccLine && (
            <div className="flex gap-3 sm:col-span-2">
              <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.cc}</span>
              <span className="text-neutral-900 break-words min-w-0">{ccLine}</span>
            </div>
          )}
          <div className="flex gap-3 sm:col-span-2 pt-1">
            <span className={`${labelWidth} shrink-0 font-semibold text-neutral-600`}>{paper.title}</span>
            <span className="font-bold text-neutral-950 text-[15px] break-words min-w-0">{title}</span>
          </div>
        </section>

        {/* Sanitized Tiptap Body */}
        <section
          className={`doc-render-body flex-1 min-h-[220px] leading-relaxed text-neutral-900 overflow-x-auto${contentLanguage === 'ko' ? ' kcn-korean-official' : ''}`}
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />

        {/* Sender Signature, Official Seal & Footer */}
        <footer className="mt-auto pt-8 border-t border-neutral-200 space-y-6">
          <div className="flex flex-col items-center justify-center py-5 min-h-[5.5rem] px-16 sm:px-24">
            <div className="relative inline-block max-w-full text-center">
              <div className="text-base sm:text-lg font-bold tracking-[0.14em] text-neutral-950 break-words">
                {senderOrg}
              </div>
              <DocSealStamp design={design} sealUnlocked={sealUnlocked} paper={paper} anchored />
            </div>
            {senderName && (
              <div className="text-xs text-neutral-600 mt-1.5 text-center">{paper.sender} · {senderName}</div>
            )}
          </div>

          {verificationUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-neutral-300 bg-neutral-50/90 px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="shrink-0 rounded border border-neutral-200 bg-white p-1.5">
                  <QRCodeSVG
                    value={verificationUrl}
                    size={64}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#171717"
                    title={`${paper.verification} · ${paper.docNumber}: ${docNumber}`}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-bold text-neutral-900 font-mono tabular-nums break-all">
                    {paper.verification} · {paper.docNumber}: {docNumber}
                  </div>
                  <p className="text-[11px] leading-snug text-neutral-600">
                    {paper.verificationDescription}
                  </p>
                </div>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-neutral-500 shrink-0">
                {paper.verified} · {dateDisplay}
              </div>
            </div>
          )}

          <DocFooterSection design={design} paper={paper} />
        </footer>
      </div>
    </article>
  );
};
