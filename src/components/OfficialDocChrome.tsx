import React, { useEffect, useMemo, useState } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { ApprovalStep, DocumentDesign, DocumentFontStyle, SecurityLevel } from '../types';
import { isSafeDesignImageUrl } from '../utils/designAssets';
import { sanitizeDocumentHtml } from '../utils/sanitize';

const SERIF_FONT_LINK_ID = 'kcn-font-noto-serif-kr';
const SERIF_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@500..700&display=swap';

const DOC_SANS_FONT_LINK_ID = 'kcn-font-noto-sans-kr';
const DOC_SANS_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400..700&display=swap';

const TIMES_FONT_LINK_ID = 'kcn-font-tinos';
const TIMES_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Tinos:ital,wght@0,400;0,700;1,400;1,700&display=swap';

function ensureFontLoaded(id: string, href: string) {
  if (typeof document === 'undefined') return;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

export function getOfficialDocFontClass(fontStyle: DocumentFontStyle): string {
  if (fontStyle === 'times') return 'font-doc-times';
  if (fontStyle === 'serif') return 'font-doc-serif';
  return 'font-doc-sans';
}

export function useOfficialDocFont(fontStyle: DocumentDesign['fontStyle']): void {
  useEffect(() => {
    if (fontStyle === 'times') {
      ensureFontLoaded(TIMES_FONT_LINK_ID, TIMES_FONT_HREF);
      ensureFontLoaded(SERIF_FONT_LINK_ID, SERIF_FONT_HREF);
    } else if (fontStyle === 'serif') {
      ensureFontLoaded(SERIF_FONT_LINK_ID, SERIF_FONT_HREF);
    } else {
      ensureFontLoaded(DOC_SANS_FONT_LINK_ID, DOC_SANS_FONT_HREF);
    }
  }, [fontStyle]);
}

export const DocBackgroundLayers: React.FC<{ design: DocumentDesign }> = ({ design }) => {
  const safeBackgroundImageUrl = useMemo(
    () => (isSafeDesignImageUrl(design.backgroundImageUrl) ? design.backgroundImageUrl : undefined),
    [design.backgroundImageUrl]
  );

  const bgOpacity =
    typeof design.backgroundOpacity === 'number' && Number.isFinite(design.backgroundOpacity)
      ? Math.min(1, Math.max(0.05, design.backgroundOpacity))
      : 0.15;

  const bgFitClass =
    design.backgroundFit === 'contain'
      ? 'w-full h-full object-contain p-4'
      : design.backgroundFit === 'center'
      ? 'max-w-[65%] max-h-[65%] object-contain'
      : 'w-full h-full object-cover';

  return (
    <>
      {safeBackgroundImageUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden flex items-center justify-center"
        >
          <img
            src={safeBackgroundImageUrl}
            alt=""
            referrerPolicy="no-referrer"
            className={bgFitClass}
            style={{ opacity: bgOpacity }}
          />
        </div>
      )}

      {design.watermarkText.trim() && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center overflow-hidden"
        >
          <span className="-rotate-24 text-4xl sm:text-5xl font-bold tracking-widest text-neutral-400/15 whitespace-nowrap">
            {design.watermarkText}
          </span>
        </div>
      )}
    </>
  );
};

interface DocApprovalTableProps {
  showApprovalBox: boolean;
  approvalBoxLabels?: string[];
  approvalSteps: ApprovalStep[];
  paper: TranslationDict['paper'];
  onClick?: () => void;
  title?: string;
}

export const DocApprovalTable: React.FC<DocApprovalTableProps> = ({
  showApprovalBox,
  approvalBoxLabels,
  approvalSteps,
  paper,
  onClick,
  title,
}) => {
  const configuredLabels = approvalBoxLabels?.slice(0, 8).map((label, index) =>
    label.trim() || String(index + 1)
  ) ?? [];
  const columns = configuredLabels.length > 0
    ? configuredLabels.map((roleLabel, index) => ({
        roleLabel,
        step: approvalSteps[index],
        key: `configured-${index}`,
      }))
    : approvalSteps.map((step) => ({
        roleLabel: step.roleLabel,
        step,
        key: `step-${step.order}`,
      }));

  if (!showApprovalBox || columns.length === 0) return null;

  const tableContent = (
    <table
      className={`border-collapse text-center text-[11px] shrink-0 bg-white/90 ${
        onClick ? 'group-hover:ring-2 group-hover:ring-neutral-400/50 transition-shadow' : ''
      }`}
    >
      <thead>
        <tr>
          <th
            rowSpan={2}
            className="border border-neutral-400 bg-neutral-100 px-2 py-1 font-semibold text-neutral-700"
          >
            {paper.approval}
          </th>
          {columns.map(({ roleLabel, key }) => (
            <th
              key={key}
              className="border border-neutral-400 bg-neutral-50 px-3 py-1 font-medium text-neutral-700 min-w-[64px]"
            >
              {roleLabel}
            </th>
          ))}
        </tr>
        <tr>
          {columns.map(({ step, key }) => (
            <td key={key} className="border border-neutral-400 px-2 py-1.5 align-middle">
              <div className="font-semibold text-neutral-900">{step?.approverName || '—'}</div>
              <div
                className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                  step?.status === 'approved'
                    ? 'text-emerald-700 font-semibold'
                    : step?.status === 'rejected'
                    ? 'text-red-700 font-semibold'
                    : 'text-neutral-400'
                }`}
              >
                {step?.status === 'approved'
                  ? `${paper.approved} ${step.actedAt ? step.actedAt.slice(5, 10) : ''}`
                  : step?.status === 'rejected'
                  ? paper.rejected
                  : paper.pending}
              </div>
            </td>
          ))}
        </tr>
      </thead>
    </table>
  );

  if (onClick) {
    return (
      <button
        type="button"
        title={title}
        onClick={onClick}
        className="max-w-full overflow-x-auto shrink-0 text-left cursor-pointer group"
      >
        {tableContent}
      </button>
    );
  }

  return <div className="max-w-full overflow-x-auto shrink-0">{tableContent}</div>;
};

interface DocLetterheadProps {
  design: DocumentDesign;
  docNumber: string;
  securityLevel: SecurityLevel;
  approvalSteps: ApprovalStep[];
  paper: TranslationDict['paper'];
  onApprovalClick?: () => void;
  approvalClickTitle?: string;
}

export const DocLetterhead: React.FC<DocLetterheadProps> = ({
  design,
  docNumber,
  securityLevel,
  approvalSteps,
  paper,
  onApprovalClick,
  approvalClickTitle,
}) => {
  const safeCustomHeaderHtml = useMemo(
    () => (design.customHeaderHtml?.trim() ? sanitizeDocumentHtml(design.customHeaderHtml) : ''),
    [design.customHeaderHtml]
  );
  const safeHeaderLogoUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerLogoUrl) ? design.headerLogoUrl : undefined),
    [design.headerLogoUrl]
  );

  const showApprovalBox = design.showApprovalBox !== false;
  const headerLogoPos = design.headerLogoPosition || 'left';
  const headerLogoHeight = Math.min(140, Math.max(20, design.headerLogoHeightPx ?? 48));

  const approvalNode = (
    <DocApprovalTable
      showApprovalBox={showApprovalBox}
      approvalBoxLabels={design.approvalBoxLabels}
      approvalSteps={approvalSteps}
      paper={paper}
      onClick={onApprovalClick}
      title={approvalClickTitle}
    />
  );

  if (safeCustomHeaderHtml) {
    return (
      <header
        className={`${design.headerShowDivider !== false ? 'border-b-2 border-neutral-900 pb-4' : 'pb-2'}`}
      >
        {headerLogoPos === 'center' ? (
          <div className="space-y-2.5">
            {safeHeaderLogoUrl && (
              <div className="flex justify-center">
                <img
                  src={safeHeaderLogoUrl}
                  alt={design.organizationTitle || paper.logo}
                  referrerPolicy="no-referrer"
                  style={{ height: `${headerLogoHeight}px`, width: 'auto' }}
                  className="object-contain max-w-full"
                />
              </div>
            )}
            <div
              className="doc-render-body doc-custom-section text-neutral-950"
              dangerouslySetInnerHTML={{ __html: safeCustomHeaderHtml }}
            />
            {approvalNode && (
              <div className="flex justify-end pt-1">{approvalNode}</div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div
              className={`flex items-center gap-3.5 min-w-0 flex-1 ${
                headerLogoPos === 'right' ? 'flex-row-reverse justify-between' : ''
              }`}
            >
              {safeHeaderLogoUrl && (
                <img
                  src={safeHeaderLogoUrl}
                  alt={design.organizationTitle || paper.logo}
                  referrerPolicy="no-referrer"
                  style={{ height: `${headerLogoHeight}px`, width: 'auto' }}
                  className="shrink-0 object-contain max-w-[180px]"
                />
              )}
              <div
                className="doc-render-body doc-custom-section min-w-0 flex-1 text-neutral-950"
                dangerouslySetInnerHTML={{ __html: safeCustomHeaderHtml }}
              />
            </div>
            {approvalNode}
          </div>
        )}
      </header>
    );
  }

  if (design.headerStyle === 'diplomatic') {
    return (
      <header className="text-center border-b-2 border-neutral-900 pb-5 space-y-1.5">
        <p className="text-[11px] font-mono tracking-widest text-neutral-500">
          {paper[securityLevel]}
        </p>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-950">
          {design.organizationTitle}
        </h1>
        <p className="text-xs tracking-wider text-neutral-600">{design.organizationSubtitle}</p>
        <p className="text-[11px] text-neutral-500 pt-1">
          {design.addressLine} · {design.contactLine}
        </p>
        {approvalNode && <div className="flex justify-center pt-2">{approvalNode}</div>}
      </header>
    );
  }

  if (design.headerStyle === 'minimal') {
    return (
      <header className="border-b border-neutral-300 pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-neutral-950">{design.organizationTitle}</h1>
            <p className="text-[11px] text-neutral-500">{design.organizationSubtitle}</p>
          </div>
          <div className="text-right font-mono text-[11px] text-neutral-600 tabular-nums">
            <div>{docNumber}</div>
            <div>{paper[securityLevel]}</div>
          </div>
        </div>
        {approvalNode && <div className="flex justify-end pt-2">{approvalNode}</div>}
      </header>
    );
  }

  return (
    <header className="border-b-2 border-neutral-900 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-neutral-950">
            {design.organizationTitle}
          </h1>
          <p className="text-xs text-neutral-600">{design.organizationSubtitle}</p>
        </div>
        {approvalNode}
      </div>
    </header>
  );
};

export const DocSealStamp: React.FC<{
  design: DocumentDesign;
  sealUnlocked: boolean;
  paper: TranslationDict['paper'];
  anchored?: boolean;
}> = ({
  design,
  sealUnlocked,
  paper,
  anchored = false,
}) => {
  const safeSealImageUrl = useMemo(
    () => (isSafeDesignImageUrl(design.sealImageUrl) ? design.sealImageUrl : undefined),
    [design.sealImageUrl]
  );
  const [isWideSignature, setIsWideSignature] = useState(false);

  useEffect(() => {
    setIsWideSignature(false);
  }, [safeSealImageUrl]);

  if (!design.showSeal) return null;

  const anchorPositionClass = !sealUnlocked
    ? 'pointer-events-none select-none absolute top-1/2 right-0 z-10 -translate-y-1/2 translate-x-[115%]'
    : isWideSignature
    ? 'pointer-events-none select-none absolute top-1/2 right-0 z-10 -translate-y-1/2 translate-x-[55%]'
    : 'pointer-events-none select-none absolute top-1/2 right-0 z-10 -translate-y-1/2 translate-x-[65%]';

  let stampContent: React.ReactNode;

  if (!sealUnlocked) {
    stampContent = (
      <div
        aria-label={paper.sealPending}
        className="w-20 h-16 shrink-0 border border-dashed border-neutral-400 rounded-sm bg-neutral-50/80 flex items-center justify-center px-1.5 py-1 text-center text-[10px] font-medium leading-snug text-neutral-500"
      >
        <span>{paper.sealPending}</span>
      </div>
    );
  } else if (safeSealImageUrl) {
    stampContent = (
      <img
        src={safeSealImageUrl}
        alt={design.sealLabel || paper.seal}
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setIsWideSignature(img.naturalWidth / img.naturalHeight > 1.35);
          }
        }}
        className={`${
          isWideSignature ? 'h-14 w-auto max-w-[7.5rem]' : 'w-16 h-16'
        } shrink-0 object-contain bg-transparent mix-blend-multiply opacity-90 pointer-events-none select-none`}
      />
    );
  } else {
    stampContent = (
      <div
        aria-label={design.sealLabel}
        className="w-16 h-16 shrink-0 border-2 border-red-700/85 rounded-sm bg-transparent mix-blend-multiply opacity-90 flex items-center justify-center p-1 text-center text-[10px] font-bold leading-tight text-red-700/90 rotate-[-3deg] pointer-events-none select-none"
      >
        <span>{design.sealLabel}</span>
      </div>
    );
  }

  if (anchored) {
    return <div className={anchorPositionClass}>{stampContent}</div>;
  }

  return <>{stampContent}</>;
};

export const DocFooterSection: React.FC<{ design: DocumentDesign; paper: TranslationDict['paper'] }> = ({ design, paper }) => {
  const safeCustomFooterHtml = useMemo(
    () => (design.customFooterHtml?.trim() ? sanitizeDocumentHtml(design.customFooterHtml) : ''),
    [design.customFooterHtml]
  );
  const safeFooterLogoUrl = useMemo(
    () => (isSafeDesignImageUrl(design.footerLogoUrl) ? design.footerLogoUrl : undefined),
    [design.footerLogoUrl]
  );

  const footerLogoPos = design.footerLogoPosition || 'left';
  const footerLogoHeight = Math.min(120, Math.max(20, design.footerLogoHeightPx ?? 32));

  if (safeCustomFooterHtml) {
    return (
      <div
        className={`${
          design.footerShowDivider !== false ? 'border-t border-neutral-200 pt-3' : 'pt-1'
        } text-[11px] text-neutral-600`}
      >
        {footerLogoPos === 'center' ? (
          <div className="space-y-2 text-center">
            {safeFooterLogoUrl && (
              <div className="flex justify-center">
                <img
                  src={safeFooterLogoUrl}
                  alt={design.organizationTitle || paper.footerLogo}
                  referrerPolicy="no-referrer"
                  style={{ height: `${footerLogoHeight}px`, width: 'auto' }}
                  className="object-contain max-w-full"
                />
              </div>
            )}
            <div
              className="doc-render-body doc-custom-section text-neutral-600"
              dangerouslySetInnerHTML={{ __html: safeCustomFooterHtml }}
            />
          </div>
        ) : (
          <div
            className={`flex items-center gap-3 ${
              footerLogoPos === 'right' ? 'flex-row-reverse justify-between' : ''
            }`}
          >
            {safeFooterLogoUrl && (
              <img
                src={safeFooterLogoUrl}
                alt={design.organizationTitle || paper.footerLogo}
                referrerPolicy="no-referrer"
                style={{ height: `${footerLogoHeight}px`, width: 'auto' }}
                className="shrink-0 object-contain max-w-[140px]"
              />
            )}
            <div
              className="doc-render-body doc-custom-section min-w-0 flex-1 text-neutral-600"
              dangerouslySetInnerHTML={{ __html: safeCustomFooterHtml }}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 border-t border-neutral-200 pt-3">
      <span>{design.addressLine}</span>
      <span className="font-mono">{design.contactLine}</span>
    </div>
  );
};
