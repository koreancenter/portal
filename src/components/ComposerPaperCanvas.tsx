import React from 'react';
import { Hash, Mic, MicOff, Users } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  ApprovalStep,
  DocumentDesign,
  DocumentStatus,
  Locale,
  MemberGroup,
  SecurityLevel,
} from '../types';
import { isOfficialSealUnlocked } from '../utils/approval';
import { formatPageBreakGuideLabel } from '../utils/a4Pagination';
import {
  DocBackgroundLayers,
  DocFooterSection,
  DocLetterhead,
  DocSealStamp,
  getOfficialDocFontClass,
  useOfficialDocFont,
} from './OfficialDocChrome';
import { TiptapWordProcessor, type TiptapWordProcessorHandle } from './TiptapWordProcessor';

interface ComposerPaperCanvasProps {
  t: TranslationDict;
  groups: MemberGroup[];
  docNumber: string;
  branchCode: string;
  securityLevel: SecurityLevel;
  title: string;
  senderOrg: string;
  senderName: string;
  recipientOrg: string;
  recipientName: string;
  recipientEmail: string;
  ccLine: string;
  bodyHtml: string;
  contentLanguage: Locale;
  design: DocumentDesign;
  approvalSteps: ApprovalStep[];
  documentStatus?: DocumentStatus;
  editorRef: React.RefObject<TiptapWordProcessorHandle | null>;
  paperRef?: React.RefObject<HTMLElement | null>;
  pageBreakOffsetsPx?: number[];
  speechLang: string;
  isDictating: boolean;
  interimTranscript: string;
  voiceError: string;
  onChangeDocNumber: (v: string) => void;
  onAutoNumber: (nextBranch?: string) => void;
  onChangeBranchCode: (v: string) => void;
  onChangeSecurityLevel: (v: SecurityLevel) => void;
  onChangeTitle: (v: string) => void;
  onChangeSenderOrg: (v: string) => void;
  onChangeSenderName: (v: string) => void;
  onChangeRecipientOrg: (v: string) => void;
  onChangeRecipientName: (v: string) => void;
  onChangeRecipientEmail: (v: string) => void;
  onChangeCcLine: (v: string) => void;
  onChangeBodyHtml: (html: string) => void;
  onToggleDictation: () => void;
  onOpenDirectory: (target: 'recipient' | 'cc') => void;
  onFocusApprovalSection: () => void;
}

export const ComposerPaperCanvas: React.FC<ComposerPaperCanvasProps> = ({
  t,
  groups,
  docNumber,
  branchCode,
  securityLevel,
  title,
  senderOrg,
  senderName,
  recipientOrg,
  recipientName,
  recipientEmail,
  ccLine,
  bodyHtml,
  contentLanguage,
  design,
  approvalSteps,
  documentStatus = 'draft',
  editorRef,
  paperRef,
  pageBreakOffsetsPx = [],
  speechLang,
  isDictating,
  interimTranscript,
  voiceError,
  onChangeDocNumber,
  onAutoNumber,
  onChangeBranchCode,
  onChangeSecurityLevel,
  onChangeTitle,
  onChangeSenderOrg,
  onChangeSenderName,
  onChangeRecipientOrg,
  onChangeRecipientName,
  onChangeRecipientEmail,
  onChangeCcLine,
  onChangeBodyHtml,
  onToggleDictation,
  onOpenDirectory,
  onFocusApprovalSection,
}) => {
  useOfficialDocFont(design.fontStyle);

  const fontClass = getOfficialDocFontClass(design.fontStyle);
  const dateDisplay = new Date().toISOString().slice(0, 10);
  const sealUnlocked = isOfficialSealUnlocked(documentStatus);

  const inlineInputClass =
    'w-full min-w-0 rounded px-1.5 py-1 sm:py-0.5 bg-transparent border border-transparent hover:border-neutral-300 focus:border-neutral-500 focus:bg-neutral-50/90 focus:outline-none transition-colors text-neutral-950 placeholder:text-neutral-400';

  return (
    <article
      ref={paperRef}
      className={`relative flex flex-col min-h-[1123px] overflow-hidden rounded-md border border-[var(--kcn-paper-border)] bg-[var(--kcn-paper-bg)] text-[var(--kcn-paper-text)] shadow-xl ${fontClass} ${
        design.density === 'compact' ? 'p-4 sm:p-8 text-[13px]' : 'p-4 sm:p-11 text-[14px]'
      }`}
    >
      <DocBackgroundLayers design={design} />

      {pageBreakOffsetsPx.map((topPx, index) => {
        const pageNum = index + 1;
        const label = formatPageBreakGuideLabel(
          t.composer.pageBreakGuide,
          pageNum,
          pageNum + 1
        );
        return (
          <div
            key={pageNum}
            aria-hidden="true"
            style={{ top: `${topPx}px` }}
            className="pointer-events-none select-none print:hidden kcn-print-hidden absolute inset-x-0 z-20 -translate-y-1/2 flex items-center"
          >
            <div className="flex-1 border-t border-dashed border-amber-500/60" />
            <span className="mx-2 rounded-full border border-amber-500/30 bg-amber-50/95 px-2.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 shadow-xs">
              {label}
            </span>
            <div className="flex-1 border-t border-dashed border-amber-500/60" />
          </div>
        );
      })}

      <div className="relative z-10 flex flex-1 flex-col gap-6">
        <DocLetterhead
          design={design}
          docNumber={docNumber}
          securityLevel={securityLevel}
          approvalSteps={approvalSteps}
          paper={t.paper}
          onApprovalClick={onFocusApprovalSection}
          approvalClickTitle={t.composer.approversLabel}
        />

        {/* Editable Official Document Metadata Block (Exact OfficialDocPaper Positions) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 border-b border-neutral-300 pb-4 text-[13px]">
          {/* Row 1 Left: 문서번호 (+ 지부 선택 & 자동부여) */}
          <div className="flex items-center gap-2 min-w-0">
            <label htmlFor="paper-doc-number" className="w-24 shrink-0 font-semibold text-neutral-600">
              {t.paper.docNumber}
            </label>
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <input
                id="paper-doc-number"
                type="text"
                value={docNumber}
                onChange={(e) => onChangeDocNumber(e.target.value)}
                className={`${inlineInputClass} font-mono tabular-nums text-[13px]`}
              />
              <select
                aria-label={t.composer.branch}
                title={t.composer.branch}
                value={branchCode}
                onChange={(e) => {
                  onChangeBranchCode(e.target.value);
                  onAutoNumber(e.target.value);
                }}
                className="shrink-0 rounded border border-neutral-300 bg-neutral-50 px-1.5 py-1 sm:py-0.5 text-[11px] font-mono text-neutral-700 hover:border-neutral-500 focus:outline-none cursor-pointer"
              >
                {groups.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.code}
                  </option>
                ))}
                {!groups.some((g) => g.code === branchCode) && (
                  <option value={branchCode}>{branchCode}</option>
                )}
              </select>
              <button
                type="button"
                title={t.composer.autoNumberBtn}
                aria-label={t.composer.autoNumberBtn}
                onClick={() => onAutoNumber()}
                className="inline-flex items-center justify-center w-8 h-8 sm:w-6 sm:h-6 rounded border border-neutral-300 bg-neutral-50 text-neutral-600 hover:border-neutral-500 hover:text-neutral-950 transition-colors shrink-0 cursor-pointer"
              >
                <Hash className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
              </button>
            </div>
          </div>

          {/* Row 1 Right: 시행일자 */}
          <div className="flex items-center gap-2">
            <span className="w-24 shrink-0 font-semibold text-neutral-600">{t.paper.issuedDate}</span>
            <span className="font-mono tabular-nums text-neutral-950 px-1.5">{dateDisplay}</span>
          </div>

          {/* Row 2 Left: 수 신 (수신 기관 + 수신자 + 이메일 + 회원 명부/그룹 연동) */}
          <div className="flex items-start gap-2 min-w-0">
            <label htmlFor="paper-recipient-org" className="w-24 shrink-0 font-semibold text-neutral-600 pt-1.5 sm:pt-1">
              {t.paper.recipient}
            </label>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-1">
                <input
                  id="paper-recipient-org"
                  type="text"
                  value={recipientOrg}
                  onChange={(e) => onChangeRecipientOrg(e.target.value)}
                  placeholder={t.composer.recipientOrg}
                  className={`${inlineInputClass} text-[13px] font-medium`}
                />
                <button
                  type="button"
                  title={t.composer.pickFromDirectoryBtn}
                  aria-label={t.composer.pickFromDirectoryBtn}
                  onClick={() => onOpenDirectory('recipient')}
                  className="inline-flex items-center justify-center w-8 h-8 sm:w-6 sm:h-6 rounded border border-neutral-300 bg-neutral-50 text-neutral-700 hover:border-neutral-900 hover:bg-neutral-900 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                <input
                  type="text"
                  aria-label={t.composer.recipientName}
                  value={recipientName}
                  onChange={(e) => onChangeRecipientName(e.target.value)}
                  placeholder={t.composer.recipientName}
                  className={`${inlineInputClass} text-xs text-neutral-700`}
                />
                <input
                  type="email"
                  aria-label={t.composer.recipientEmail}
                  value={recipientEmail}
                  onChange={(e) => onChangeRecipientEmail(e.target.value)}
                  placeholder={t.composer.recipientEmail}
                  className={`${inlineInputClass} text-xs font-mono text-neutral-600`}
                />
              </div>
            </div>
          </div>

          {/* Row 2 Right: 보안등급 */}
          <div className="flex items-start gap-2 min-w-0">
            <label htmlFor="paper-security" className="w-24 shrink-0 font-semibold text-neutral-600 pt-1.5 sm:pt-1">
              {t.paper.securityLevel}
            </label>
            <select
              id="paper-security"
              value={securityLevel}
              onChange={(e) => onChangeSecurityLevel(e.target.value as SecurityLevel)}
              className="flex-1 min-w-0 rounded px-1.5 py-1.5 sm:py-1 bg-transparent border border-transparent hover:border-neutral-300 focus:border-neutral-500 focus:bg-neutral-50/90 focus:outline-none font-mono text-xs text-neutral-800 cursor-pointer"
            >
              <option value="public">{t.paper.public}</option>
              <option value="internal">{t.paper.internal}</option>
              <option value="confidential">{t.paper.confidential}</option>
              <option value="restricted">{t.paper.restricted}</option>
            </select>
          </div>

          {/* Row 3 Full Width: 참 조 (+ 회원 명부/그룹 연동) */}
          <div className="flex items-center gap-2 sm:col-span-2 min-w-0">
            <label htmlFor="paper-cc" className="w-24 shrink-0 font-semibold text-neutral-600">
              {t.paper.cc}
            </label>
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <input
                id="paper-cc"
                type="text"
                value={ccLine}
                onChange={(e) => onChangeCcLine(e.target.value)}
                placeholder={t.composer.ccPlaceholder}
                className={`${inlineInputClass} text-[13px]`}
              />
              <button
                type="button"
                title={t.composer.pickCcFromDirectoryBtn}
                aria-label={t.composer.pickCcFromDirectoryBtn}
                onClick={() => onOpenDirectory('cc')}
                className="inline-flex items-center justify-center w-8 h-8 sm:w-6 sm:h-6 rounded border border-neutral-300 bg-neutral-50 text-neutral-700 hover:border-neutral-900 hover:bg-neutral-900 hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Row 4 Full Width: 제 목 */}
          <div className="flex items-center gap-2 sm:col-span-2 pt-1 min-w-0">
            <label htmlFor="paper-title" className="w-24 shrink-0 font-semibold text-neutral-600">
              {t.paper.title}
            </label>
            <input
              id="paper-title"
              type="text"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder={t.paper.titlePlaceholder}
              className={`${inlineInputClass} font-bold text-[15px] text-neutral-950`}
            />
          </div>
        </section>

        {/* Direct Paper Body Editor (Tiptap in Paper Mode) */}
        <section className="flex-1 flex flex-col gap-2">
          {isDictating && (
            <div
              role="status"
              aria-live="polite"
              data-non-printable-chrome="true"
              className="rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs text-neutral-700 flex items-center justify-between gap-2"
            >
              <span className="truncate">
                {interimTranscript || t.composer.voiceListeningHint}
              </span>
              <span className="font-mono text-[11px] text-neutral-500 shrink-0">{speechLang}</span>
            </div>
          )}

          {voiceError && (
            <p role="alert" data-non-printable-chrome="true" className="text-xs font-medium text-red-600">
              {voiceError}
            </p>
          )}

          <TiptapWordProcessor
            ref={editorRef}
            value={bodyHtml}
            contentLanguage={contentLanguage}
            onChange={onChangeBodyHtml}
            placeholder={t.composer.editorPlaceholder}
            fontStyle={design.fontStyle}
            colorLabels={t.composer}
            tableLabels={t.composer.table}
            listLabels={t.composer.list}
            paperMode
            toolbarRight={
              <button
                type="button"
                aria-pressed={isDictating}
                aria-label={isDictating ? t.composer.voiceStopBtn : t.composer.voiceStartBtn}
                title={`${isDictating ? t.composer.voiceStopBtn : t.composer.voiceStartBtn} (${speechLang})`}
                onClick={onToggleDictation}
                className={`inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md transition-colors cursor-pointer shrink-0 mr-0.5 ${
                  isDictating
                    ? 'bg-red-600 text-white'
                    : 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950'
                }`}
              >
                {isDictating ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            }
          />
        </section>

        {/* Editable Sender Signature & Official Seal (Matches OfficialDocPaper 1:1) */}
        <footer className="mt-auto pt-8 border-t border-neutral-200 space-y-6">
          <div className="flex flex-col items-center justify-center py-5 min-h-[5.5rem] px-16 sm:px-24">
            <div className="relative inline-grid max-w-full items-center justify-items-center">
              <span
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 whitespace-pre px-2 py-1 sm:py-0.5 text-base sm:text-lg font-bold tracking-[0.14em]"
              >
                {senderOrg || t.composer.senderOrg || ' '}
              </span>
              <input
                type="text"
                aria-label={t.composer.senderOrg}
                value={senderOrg}
                onChange={(e) => onChangeSenderOrg(e.target.value)}
                placeholder={t.composer.senderOrg}
                className="col-start-1 row-start-1 w-full min-w-[8ch] text-center text-base sm:text-lg font-bold tracking-[0.14em] text-neutral-950 bg-transparent rounded px-2 py-1 sm:py-0.5 border border-transparent hover:border-neutral-300 focus:border-neutral-500 focus:bg-neutral-50/90 focus:outline-none transition-colors"
              />
              <DocSealStamp design={design} sealUnlocked={sealUnlocked} paper={t.paper} anchored />
            </div>
            <div className="mt-1.5 inline-flex items-center justify-center gap-1 text-xs text-neutral-600">
              <span className="shrink-0">{t.paper.sender} ·</span>
              <input
                type="text"
                aria-label={t.composer.senderName}
                value={senderName}
                onChange={(e) => onChangeSenderName(e.target.value)}
                placeholder={t.composer.senderName}
                className="w-36 text-center text-xs text-neutral-700 bg-transparent rounded px-1.5 py-0.5 border border-transparent hover:border-neutral-300 focus:border-neutral-500 focus:bg-neutral-50/90 focus:outline-none transition-colors"
              />
            </div>
          </div>

          <DocFooterSection design={design} paper={t.paper} />
        </footer>
      </div>
    </article>
  );
};
