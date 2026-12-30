import React, { useEffect, useMemo, useState } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type {
  ApprovalStep,
  DesignBackgroundFit,
  DocumentDesign,
  DocumentFontStyle,
  SecurityLevel,
} from '../types';
import { isSafeDesignImageUrl, NO_SECTION_PRESET_ID } from '../utils/designAssets';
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

function getSectionBgFitClass(fit?: DesignBackgroundFit): string {
  if (fit === 'contain') return 'w-full h-full object-contain';
  if (fit === 'center') return 'max-w-[85%] max-h-[85%] object-contain';
  return 'w-full h-full object-cover';
}

function getHeaderBleedClass(density: DocumentDesign['density'], fullBleed: boolean): string {
  if (!fullBleed) return '';
  return density === 'compact' ? '-mx-8 -mt-8 px-8 py-6' : '-mx-11 -mt-11 px-11 py-8';
}

function getFooterBleedClass(density: DocumentDesign['density'], fullBleed: boolean): string {
  if (!fullBleed) return '';
  return density === 'compact' ? '-mx-8 -mb-8 px-8 pb-8' : '-mx-11 -mb-11 px-11 pb-11';
}

const DocSectionBackgroundLayer: React.FC<{
  imageUrl?: string;
  opacity?: number;
  fit?: DesignBackgroundFit;
  testId: string;
}> = ({ imageUrl, opacity, fit, testId }) => {
  if (!imageUrl) return null;
  const safeOpacity =
    typeof opacity === 'number' && Number.isFinite(opacity)
      ? Math.min(1, Math.max(0.05, opacity))
      : 1;
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden flex items-center justify-center"
    >
      <img
        src={imageUrl}
        alt=""
        referrerPolicy="no-referrer"
        className={getSectionBgFitClass(fit)}
        style={{ opacity: safeOpacity }}
      />
    </div>
  );
};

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
  const safeHeaderBgUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerBgImageUrl) ? design.headerBgImageUrl : undefined),
    [design.headerBgImageUrl]
  );

  const showApprovalBox = design.showApprovalBox !== false;
  const headerLogoPos = design.headerLogoPosition || 'left';
  const headerLogoHeight = Math.min(140, Math.max(20, design.headerLogoHeightPx ?? 48));
  const headerFullBleed = Boolean(safeHeaderBgUrl) && design.headerBgFullBleed !== false;
  const headerBleedClass = getHeaderBleedClass(design.density, headerFullBleed);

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

  if (design.headerPresetId === NO_SECTION_PRESET_ID) {
    return approvalNode ? <header className="flex justify-end pb-2">{approvalNode}</header> : null;
  }

  const useCustomHeader =
    Boolean(design.headerPresetId) ||
    hasMeaningfulSectionHtml(safeCustomHeaderHtml) ||
    Boolean(safeHeaderBgUrl);

  if (useCustomHeader) {
    const hasHtml = hasMeaningfulSectionHtml(safeCustomHeaderHtml);
    return (
      <header
        className={`relative flex flex-col justify-center overflow-hidden ${
          headerFullBleed ? headerBleedClass : safeHeaderBgUrl ? 'px-4 py-6' : 'pt-1 pb-4'
        } ${
          safeHeaderBgUrl && !hasHtml && !safeHeaderLogoUrl ? 'min-h-[96px]' : ''
        } ${design.headerShowDivider !== false ? 'border-b-2 border-neutral-900' : ''}`}
      >
        <DocSectionBackgroundLayer
          imageUrl={safeHeaderBgUrl}
          opacity={design.headerBgOpacity}
          fit={design.headerBgFit}
          testId="header-background-layer"
        />
        <div className="relative z-10 w-full">
        {headerLogoPos === 'center' || !hasHtml ? (
          <div className="space-y-2.5">
            {safeHeaderLogoUrl && (
              <div
                className={`flex ${
                  headerLogoPos === 'left'
                    ? 'justify-start'
                    : headerLogoPos === 'right'
                      ? 'justify-end'
                      : 'justify-center'
                }`}
              >
                <img
                  src={safeHeaderLogoUrl}
                  alt={design.organizationTitle || paper.logo}
                  referrerPolicy="no-referrer"
                  style={{ height: `${headerLogoHeight}px`, width: 'auto' }}
                  className="object-contain max-w-full"
                />
              </div>
            )}
            {hasHtml && (
              <div
                className="doc-render-body doc-custom-section text-neutral-950"
                dangerouslySetInnerHTML={{ __html: safeCustomHeaderHtml }}
              />
            )}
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
                  className="shrink-0 object-contain max-w-[220px]"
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
        </div>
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

const ID_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function formatIndonesianDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = ID_MONTHS[monthIdx];
  if (!monthName || !Number.isFinite(day)) return isoDate;
  return `${day} ${monthName} ${year}`;
}

export const DocApprovalCompactLine: React.FC<{
  showApprovalBox: boolean;
  approvalBoxLabels?: string[];
  approvalSteps: ApprovalStep[];
  paper: TranslationDict['paper'];
}> = ({ showApprovalBox, approvalBoxLabels, approvalSteps, paper }) => {
  const configuredLabels =
    approvalBoxLabels?.slice(0, 8).map((label, index) => label.trim() || String(index + 1)) ?? [];
  const columns =
    configuredLabels.length > 0
      ? configuredLabels.map((roleLabel, index) => ({
          roleLabel,
          step: approvalSteps[index],
          key: `compact-configured-${index}`,
        }))
      : approvalSteps.map((step) => ({
          roleLabel: step.roleLabel,
          step,
          key: `compact-step-${step.order}`,
        }));

  if (!showApprovalBox || columns.length === 0) return null;

  return (
    <div
      data-testid="kr-approval-summary"
      className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-neutral-300 pt-2.5 text-[11px] text-neutral-700"
    >
      {columns.map(({ roleLabel, step, key }) => (
        <div key={key} className="inline-flex items-baseline gap-1.5">
          <span className="text-neutral-500">{roleLabel}</span>
          <span className="font-semibold text-neutral-900">{step?.approverName || '—'}</span>
          {step?.status === 'approved' && (
            <span className="font-mono text-[10px] tabular-nums text-emerald-700">
              {paper.approved}
              {step.actedAt ? ` ${step.actedAt.slice(5, 10)}` : ''}
            </span>
          )}
          {step?.status === 'rejected' && (
            <span className="font-mono text-[10px] text-red-700">{paper.rejected}</span>
          )}
        </div>
      ))}
    </div>
  );
};

export function hasMeaningfulSectionHtml(html: string): boolean {
  if (!html) return false;
  if (/<img\b/i.test(html)) return true;
  const textOnly = html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return textOnly.length > 0;
}

const DocCustomHeaderBlock: React.FC<{
  safeHeaderLogoUrl?: string;
  safeCustomHeaderHtml: string;
  logoPos: 'left' | 'center' | 'right';
  logoHeight: number;
  altText: string;
}> = ({ safeHeaderLogoUrl, safeCustomHeaderHtml, logoPos, logoHeight, altText }) => {
  const hasHtml = hasMeaningfulSectionHtml(safeCustomHeaderHtml);

  if (logoPos === 'center' || !hasHtml) {
    const justifyClass =
      logoPos === 'left'
        ? 'justify-start'
        : logoPos === 'right'
          ? 'justify-end'
          : 'justify-center';
    return (
      <div className="space-y-2">
        {safeHeaderLogoUrl && (
          <div className={`flex ${justifyClass}`}>
            <img
              src={safeHeaderLogoUrl}
              alt={altText}
              referrerPolicy="no-referrer"
              style={{ height: `${logoHeight}px`, width: 'auto' }}
              className="object-contain max-w-full"
            />
          </div>
        )}
        {hasHtml && (
          <div
            className="doc-render-body doc-custom-section text-neutral-950"
            dangerouslySetInnerHTML={{ __html: safeCustomHeaderHtml }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-4 min-w-0 ${
        logoPos === 'right' ? 'flex-row-reverse justify-between' : ''
      }`}
    >
      {safeHeaderLogoUrl && (
        <img
          src={safeHeaderLogoUrl}
          alt={altText}
          referrerPolicy="no-referrer"
          style={{ height: `${logoHeight}px`, width: 'auto' }}
          className="shrink-0 object-contain max-w-[220px]"
        />
      )}
      <div
        className="doc-render-body doc-custom-section min-w-0 flex-1 text-neutral-950"
        dangerouslySetInnerHTML={{ __html: safeCustomHeaderHtml }}
      />
    </div>
  );
};

export const DocKrOfficialHeader: React.FC<{
  design: DocumentDesign;
  paper: TranslationDict['paper'];
}> = ({ design, paper }) => {
  const safeCustomHeaderHtml = useMemo(
    () => (design.customHeaderHtml?.trim() ? sanitizeDocumentHtml(design.customHeaderHtml) : ''),
    [design.customHeaderHtml]
  );
  const safeHeaderLogoUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerLogoUrl) ? design.headerLogoUrl : undefined),
    [design.headerLogoUrl]
  );
  const safeHeaderBgUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerBgImageUrl) ? design.headerBgImageUrl : undefined),
    [design.headerBgImageUrl]
  );
  const headerLogoPos = design.headerLogoPosition || 'center';
  if (design.headerPresetId === NO_SECTION_PRESET_ID) {
    return null;
  }
  const headerLogoHeight = Math.min(140, Math.max(20, design.headerLogoHeightPx ?? 48));
  const useCustomHeader =
    Boolean(design.headerPresetId) ||
    hasMeaningfulSectionHtml(safeCustomHeaderHtml) ||
    Boolean(safeHeaderBgUrl);
  const headerFullBleed = Boolean(safeHeaderBgUrl) && design.headerBgFullBleed !== false;
  const headerBleedClass = getHeaderBleedClass(design.density, headerFullBleed);

  if (useCustomHeader) {
    const hasHtml = hasMeaningfulSectionHtml(safeCustomHeaderHtml);
    return (
      <header
        data-testid="kr-official-custom-header"
        className={`relative flex flex-col justify-center overflow-hidden ${
          headerFullBleed ? headerBleedClass : safeHeaderBgUrl ? 'px-4 py-6' : 'pt-1 pb-4'
        } ${
          safeHeaderBgUrl && !hasHtml && !safeHeaderLogoUrl ? 'min-h-[96px]' : ''
        } ${design.headerShowDivider === true ? 'border-b border-neutral-300' : ''}`}
      >
        <DocSectionBackgroundLayer
          imageUrl={safeHeaderBgUrl}
          opacity={design.headerBgOpacity}
          fit={design.headerBgFit}
          testId="header-background-layer"
        />
        <div className="relative z-10 w-full">
          <DocCustomHeaderBlock
            safeHeaderLogoUrl={safeHeaderLogoUrl}
            safeCustomHeaderHtml={safeCustomHeaderHtml}
            logoPos={headerLogoPos}
            logoHeight={headerLogoHeight}
            altText={design.organizationTitle || paper.logo}
          />
        </div>
      </header>
    );
  }

  return (
    <header className="text-center pb-2 space-y-1">
      {safeHeaderLogoUrl && (
        <div className="flex justify-center pb-1">
          <img
            src={safeHeaderLogoUrl}
            alt={design.organizationTitle || paper.logo}
            referrerPolicy="no-referrer"
            style={{ height: `${headerLogoHeight}px`, width: 'auto' }}
            className="object-contain max-w-full"
          />
        </div>
      )}
      <h1 className="text-xl sm:text-2xl font-bold tracking-[0.18em] text-neutral-950">
        {design.organizationTitle}
      </h1>
      {design.organizationSubtitle && (
        <p className="text-[11px] tracking-wider text-neutral-500">{design.organizationSubtitle}</p>
      )}
    </header>
  );
};

export const DocKopSuratHeader: React.FC<{
  design: DocumentDesign;
  paper: TranslationDict['paper'];
}> = ({ design, paper }) => {
  const safeCustomHeaderHtml = useMemo(
    () => (design.customHeaderHtml?.trim() ? sanitizeDocumentHtml(design.customHeaderHtml) : ''),
    [design.customHeaderHtml]
  );
  const safeHeaderLogoUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerLogoUrl) ? design.headerLogoUrl : undefined),
    [design.headerLogoUrl]
  );
  const safeHeaderBgUrl = useMemo(
    () => (isSafeDesignImageUrl(design.headerBgImageUrl) ? design.headerBgImageUrl : undefined),
    [design.headerBgImageUrl]
  );
  const headerLogoPos = design.headerLogoPosition || 'left';
  if (design.headerPresetId === NO_SECTION_PRESET_ID) {
    return null;
  }
  const headerLogoHeight = Math.min(140, Math.max(20, design.headerLogoHeightPx ?? 64));
  const useCustomHeader =
    Boolean(design.headerPresetId) ||
    hasMeaningfulSectionHtml(safeCustomHeaderHtml) ||
    Boolean(safeHeaderBgUrl);
  const headerFullBleed = Boolean(safeHeaderBgUrl) && design.headerBgFullBleed !== false;
  const headerBleedClass = getHeaderBleedClass(design.density, headerFullBleed);

  if (useCustomHeader) {
    const hasHtml = hasMeaningfulSectionHtml(safeCustomHeaderHtml);
    return (
      <header data-testid="id-kop-surat-header" className="pb-1">
        <div
          className={`relative flex flex-col justify-center overflow-hidden ${
            headerFullBleed ? headerBleedClass : safeHeaderBgUrl ? 'px-4 py-6' : 'pt-1 pb-4'
          } ${
            safeHeaderBgUrl && !hasHtml && !safeHeaderLogoUrl ? 'min-h-[96px]' : ''
          }`}
        >
          <DocSectionBackgroundLayer
            imageUrl={safeHeaderBgUrl}
            opacity={design.headerBgOpacity}
            fit={design.headerBgFit}
            testId="header-background-layer"
          />
          <div className="relative z-10 w-full">
            <DocCustomHeaderBlock
              safeHeaderLogoUrl={safeHeaderLogoUrl}
              safeCustomHeaderHtml={safeCustomHeaderHtml}
              logoPos={headerLogoPos}
              logoHeight={headerLogoHeight}
              altText={design.organizationTitle || paper.logo}
            />
          </div>
        </div>
        {design.headerShowDivider !== false && (
          <>
            <div aria-hidden="true" className="border-t-[3px] border-neutral-900" />
            <div aria-hidden="true" className="mt-[2px] border-t border-neutral-900" />
          </>
        )}
      </header>
    );
  }

  return (
    <header data-testid="id-kop-surat-header" className="pb-1">
      <div className="flex items-center gap-4 pb-2.5">
        {safeHeaderLogoUrl && (
          <img
            src={safeHeaderLogoUrl}
            alt={design.organizationTitle || paper.logo}
            referrerPolicy="no-referrer"
            style={{ height: `${headerLogoHeight}px`, width: 'auto' }}
            className="shrink-0 object-contain max-w-[140px]"
          />
        )}
        <div className="flex-1 min-w-0 text-center space-y-0.5">
          <h1 className="text-lg sm:text-xl font-bold uppercase tracking-wide text-neutral-950 leading-tight">
            {design.organizationTitle}
          </h1>
          {design.organizationSubtitle && (
            <p className="text-xs font-medium text-neutral-700">{design.organizationSubtitle}</p>
          )}
          {design.addressLine && (
            <p className="text-[11px] text-neutral-600 leading-snug">{design.addressLine}</p>
          )}
          {design.contactLine && (
            <p className="text-[11px] text-neutral-600 leading-snug">{design.contactLine}</p>
          )}
        </div>
        {safeHeaderLogoUrl && (
          <div aria-hidden="true" className="shrink-0 w-[64px] hidden sm:block" />
        )}
      </div>
      {/* Classic Indonesian Kop Surat double rule (thick top + thin bottom) */}
      <div aria-hidden="true" className="border-t-[3px] border-neutral-900" />
      <div aria-hidden="true" className="mt-[2px] border-t border-neutral-900" />
    </header>
  );
};

export const DocIdSignatureBlock: React.FC<{
  design: DocumentDesign;
  senderOrg: string;
  senderName: string;
  sealUnlocked: boolean;
  paper: TranslationDict['paper'];
}> = ({ design, senderOrg, senderName, sealUnlocked, paper }) => {
  const safeSignatureUrl = useMemo(
    () =>
      isSafeDesignImageUrl(design.representativeSignatureUrl)
        ? design.representativeSignatureUrl
        : undefined,
    [design.representativeSignatureUrl]
  );

  const repTitle = design.representativeTitle?.trim() || senderOrg;
  const showOrgSubtitle = Boolean(design.representativeTitle?.trim() && senderOrg.trim());
  const repName = design.representativeName?.trim() || senderName.trim() || senderOrg;

  return (
    <div data-testid="id-signature-block" className="flex justify-end">
      <div className="w-64 max-w-full text-center space-y-1">
        <div className="text-[13px] font-semibold text-neutral-900 leading-snug">{repTitle}</div>
        {showOrgSubtitle && (
          <div className="text-xs text-neutral-700 leading-snug">{senderOrg}</div>
        )}

        <div className="relative mx-auto my-2 flex h-20 w-48 items-center justify-center">
          {sealUnlocked ? (
            <>
              {safeSignatureUrl && (
                <img
                  src={safeSignatureUrl}
                  alt={repName}
                  referrerPolicy="no-referrer"
                  data-testid="id-representative-signature"
                  className="max-h-16 max-w-[160px] object-contain bg-transparent mix-blend-multiply opacity-90 pointer-events-none select-none"
                />
              )}
              {design.showSeal && (
                <div
                  data-testid="id-seal-overlay"
                  className={
                    safeSignatureUrl
                      ? 'pointer-events-none select-none absolute left-2 top-1/2 -translate-y-1/2 z-10'
                      : 'pointer-events-none select-none'
                  }
                >
                  <DocSealStamp design={design} sealUnlocked={sealUnlocked} paper={paper} />
                </div>
              )}
            </>
          ) : (
            <DocSealStamp design={design} sealUnlocked={false} paper={paper} />
          )}
        </div>

        <div className="text-[13px] font-bold underline underline-offset-4 text-neutral-950">
          {repName}
        </div>
      </div>
    </div>
  );
};

export const DocFooterSection: React.FC<{
  design: DocumentDesign;
  paper: TranslationDict['paper'];
  hideTopDivider?: boolean;
}> = ({ design, paper, hideTopDivider = false }) => {
  const safeCustomFooterHtml = useMemo(
    () => (design.customFooterHtml?.trim() ? sanitizeDocumentHtml(design.customFooterHtml) : ''),
    [design.customFooterHtml]
  );
  const safeFooterLogoUrl = useMemo(
    () => (isSafeDesignImageUrl(design.footerLogoUrl) ? design.footerLogoUrl : undefined),
    [design.footerLogoUrl]
  );
  const safeFooterBgUrl = useMemo(
    () => (isSafeDesignImageUrl(design.footerBgImageUrl) ? design.footerBgImageUrl : undefined),
    [design.footerBgImageUrl]
  );

  if (design.footerPresetId === NO_SECTION_PRESET_ID) {
    return null;
  }

  const footerLogoPos = design.footerLogoPosition || 'left';
  const footerLogoHeight = Math.min(120, Math.max(20, design.footerLogoHeightPx ?? 32));
  const hasHtml = hasMeaningfulSectionHtml(safeCustomFooterHtml);
  const useCustomFooter =
    Boolean(design.footerPresetId) || hasHtml || Boolean(safeFooterBgUrl);
  const footerFullBleed = Boolean(safeFooterBgUrl) && design.footerBgFullBleed !== false;
  const footerBleedClass = getFooterBleedClass(design.density, footerFullBleed);

  if (useCustomFooter) {
    return (
      <div
        data-testid="custom-footer-section"
        className={`relative overflow-hidden ${footerBleedClass} ${
          safeFooterBgUrl && !hasHtml && !safeFooterLogoUrl ? 'min-h-[56px]' : ''
        } ${
          !hideTopDivider && design.footerShowDivider !== false
            ? 'border-t border-neutral-200 pt-3'
            : 'pt-2'
        } ${!footerFullBleed ? 'pb-1' : ''} text-[11px] text-neutral-600`}
      >
        <DocSectionBackgroundLayer
          imageUrl={safeFooterBgUrl}
          opacity={design.footerBgOpacity}
          fit={design.footerBgFit}
          testId="footer-background-layer"
        />
        <div className="relative z-10">
        {footerLogoPos === 'center' || !hasHtml ? (
          <div className="space-y-2 text-center">
            {safeFooterLogoUrl && (
              <div
                className={`flex ${
                  footerLogoPos === 'left'
                    ? 'justify-start'
                    : footerLogoPos === 'right'
                      ? 'justify-end'
                      : 'justify-center'
                }`}
              >
                <img
                  src={safeFooterLogoUrl}
                  alt={design.organizationTitle || paper.footerLogo}
                  referrerPolicy="no-referrer"
                  style={{ height: `${footerLogoHeight}px`, width: 'auto' }}
                  className="object-contain max-w-full"
                />
              </div>
            )}
            {hasHtml && (
              <div
                className="doc-render-body doc-custom-section text-neutral-600"
                dangerouslySetInnerHTML={{ __html: safeCustomFooterHtml }}
              />
            )}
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
                className="shrink-0 object-contain max-w-[180px]"
              />
            )}
            <div
              className="doc-render-body doc-custom-section min-w-0 flex-1 text-neutral-600"
              dangerouslySetInnerHTML={{ __html: safeCustomFooterHtml }}
            />
          </div>
        )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 ${
        hideTopDivider ? 'pt-1' : 'border-t border-neutral-200 pt-3'
      }`}
    >
      <span>{design.addressLine}</span>
      <span className="font-mono">{design.contactLine}</span>
    </div>
  );
};
