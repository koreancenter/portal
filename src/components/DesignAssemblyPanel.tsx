import React, { useRef } from 'react';
import {
  Ban,
  Crosshair,
  ImagePlus,
  LayoutPanelTop,
  ListChecks,
  Maximize2,
  Minimize2,
  PanelBottom,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Stamp,
  Trash2,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  DesignAsset,
  DesignAssetCategory,
  DesignBackgroundFit,
  DesignLibrary,
  DocumentDesign,
  DocumentFontStyle,
  DocumentHeaderStyle,
  DocumentLayoutPreset,
} from '../types';
import {
  applyBackgroundAssetToDesign,
  applyFooterPresetToDesign,
  applyHeaderPresetToDesign,
  applySealAssetToDesign,
  applySignatureAssetToDesign,
  NO_SECTION_PRESET_ID,
} from '../utils/designAssets';
import { Select } from './ui';

interface DesignAssemblyPanelProps {
  t: TranslationDict;
  designLibrary: DesignLibrary;
  activeLayout: DocumentLayoutPreset;
  baseDesign: DocumentDesign;
  setBaseDesign: React.Dispatch<React.SetStateAction<DocumentDesign>>;
  onSwitchLayout: (nextLayout: DocumentLayoutPreset) => void;
  inlineAssets: DesignAsset[];
  backgroundAssets: DesignAsset[];
  groupCode: string | null;
  busy: boolean;
  bgUploadName: string;
  setBgUploadName: (v: string) => void;
  onUploadAssetFile: (file: File | undefined, category: DesignAssetCategory, name: string) => void;
  onRemoveAsset: (asset: DesignAsset) => void;
  onEditSectionPreset: (type: 'header' | 'footer', presetId?: string) => void;
  onCreateSectionPreset: (type: 'header' | 'footer') => void;
  onSyncDraftFromPresetId: (type: 'header' | 'footer', presetId: string) => void;
}

const STANDARD_TABS: Array<{
  id: DocumentLayoutPreset;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'kcn-standard',
    shortLabel: 'KCN 공용',
    description: '헤더·푸터·결재란·직인을 모두 자유롭게 구성하는 글로벌 공문 서식입니다.',
  },
  {
    id: 'kr-official',
    shortLabel: '한국 표준 시행문',
    description: '헤더에는 기관명·로고만 배치하고, 회사 정보(주소·연락처)는 푸터에서 관리합니다.',
  },
  {
    id: 'id-dinas',
    shortLabel: '인도네시아 표준',
    description: 'Kop Surat 헤더에 회사 정보를 포함하며, 하단은 대표자 서명·직인·Tembusan으로 구성됩니다.',
  },
];

export const DesignAssemblyPanel: React.FC<DesignAssemblyPanelProps> = ({
  t,
  designLibrary,
  activeLayout,
  baseDesign,
  setBaseDesign,
  onSwitchLayout,
  inlineAssets,
  backgroundAssets,
  groupCode,
  busy,
  bgUploadName,
  setBgUploadName,
  onUploadAssetFile,
  onRemoveAsset,
  onEditSectionPreset,
  onCreateSectionPreset,
  onSyncDraftFromPresetId,
}) => {
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const activeTabInfo = STANDARD_TABS.find((s) => s.id === activeLayout) ?? STANDARD_TABS[0];
  const isIdDinas = activeLayout === 'id-dinas';
  const currentHeaderValue =
    !baseDesign.headerPresetId || baseDesign.headerPresetId === NO_SECTION_PRESET_ID
      ? ''
      : baseDesign.headerPresetId;
  const currentFooterValue =
    isIdDinas || !baseDesign.footerPresetId || baseDesign.footerPresetId === NO_SECTION_PRESET_ID
      ? ''
      : baseDesign.footerPresetId;

  return (
    <div className="space-y-4">
      {/* 1. Standard Selector (3-way Segmented Tabs) */}
      <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
            {t.design.layoutPresetLabel}
          </h2>
          <span className="text-[11px] text-[var(--kcn-text-subtle)]">
            표준별 독립 설정
          </span>
        </div>

        <div
          role="tablist"
          aria-label={t.design.layoutPresetLabel}
          className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1"
        >
          {STANDARD_TABS.map((tab) => {
            const active = activeLayout === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSwitchLayout(tab.id)}
                className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] shadow-xs'
                    : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface)] hover:text-[var(--kcn-text)]'
                }`}
              >
                {tab.shortLabel}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[var(--kcn-text-muted)] leading-relaxed">
          {activeTabInfo.description}
        </p>
      </section>

      {/* 2. Header & Footer Binding Card */}
      <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3.5">
        <div className="flex items-center gap-2">
          <LayoutPanelTop className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
            {isIdDinas ? 'Kop Surat 헤더 연결' : '헤더 · 푸터 연결'}
          </h2>
        </div>

        {/* Header Preset Row */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--kcn-text-muted)]">
            {isIdDinas
              ? 'Kop Surat 헤더 프리셋 (로고 · 기관명 · 회사정보)'
              : activeLayout === 'kr-official'
                ? '시행문 헤더 프리셋 (기관명 · 로고 전용)'
                : t.design.selectHeaderPreset}
          </label>
          <div className="flex items-center gap-1.5">
            <select
              aria-label={t.design.selectHeaderPreset}
              value={currentHeaderValue}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setBaseDesign((prev) =>
                    applyHeaderPresetToDesign(prev, null, designLibrary.assets)
                  );
                } else {
                  const found = designLibrary.headerPresets.find((p) => p.id === val);
                  if (found) {
                    onSyncDraftFromPresetId('header', found.id);
                    setBaseDesign((prev) =>
                      applyHeaderPresetToDesign(prev, found, designLibrary.assets)
                    );
                  }
                }
              }}
              className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            >
              <option value="">{t.design.legacyHeaderOption}</option>
              {designLibrary.headerPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              title="선택한 헤더 편집"
              onClick={() => onEditSectionPreset('header', currentHeaderValue || undefined)}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-xs font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>편집</span>
            </button>
            <button
              type="button"
              title={t.design.newHeaderBtn}
              aria-label={t.design.newHeaderBtn}
              onClick={() => onCreateSectionPreset('header')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Footer Preset Row (hidden for id-dinas) */}
        {isIdDinas ? (
          <div className="flex items-center gap-2 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-xs text-[var(--kcn-text-subtle)]">
            <PanelBottom className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>인도네시아 표준(Surat Dinas)은 회사 정보 푸터를 출력하지 않습니다.</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--kcn-text-muted)]">
              {activeLayout === 'kr-official'
                ? '시행문 푸터 프리셋 (회사 주소 · 연락처)'
                : t.design.selectFooterPreset}
            </label>
            <div className="flex items-center gap-1.5">
              <select
                aria-label={t.design.selectFooterPreset}
                value={currentFooterValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setBaseDesign((prev) =>
                      applyFooterPresetToDesign(prev, null, designLibrary.assets)
                    );
                  } else {
                    const found = designLibrary.footerPresets.find((p) => p.id === val);
                    if (found) {
                      onSyncDraftFromPresetId('footer', found.id);
                      setBaseDesign((prev) =>
                        applyFooterPresetToDesign(prev, found, designLibrary.assets)
                      );
                    }
                  }
                }}
                className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
              >
                <option value="">{t.design.legacyFooterOption}</option>
                {designLibrary.footerPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                title="선택한 푸터 편집"
                onClick={() => onEditSectionPreset('footer', currentFooterValue || undefined)}
                className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-xs font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>편집</span>
              </button>
              <button
                type="button"
                title={t.design.newFooterBtn}
                aria-label={t.design.newFooterBtn}
                onClick={() => onCreateSectionPreset('footer')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. Standard-Specific Seal / Signature / Approval Box Card */}
      <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-4">
        <div className="flex items-center gap-2">
          {isIdDinas ? (
            <Stamp className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          ) : (
            <ListChecks className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          )}
          <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
            {isIdDinas ? '대표자 서명 · 직인 · 발행지' : '직인(관인) · 결재란'}
          </h2>
        </div>

        {/* Indonesian Representative Signature Profile (promoted front & center for id-dinas) */}
        {isIdDinas && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-[var(--kcn-border)]">
            <div>
              <label
                htmlFor="studio-rep-name"
                className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1"
              >
                {t.design.representativeNameLabel}
              </label>
              <input
                id="studio-rep-name"
                type="text"
                value={baseDesign.representativeName ?? ''}
                onChange={(e) =>
                  setBaseDesign({ ...baseDesign, representativeName: e.target.value })
                }
                placeholder="Budi Santoso"
                className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
              />
            </div>

            <div>
              <label
                htmlFor="studio-rep-title"
                className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1"
              >
                {t.design.representativeTitleLabel}
              </label>
              <input
                id="studio-rep-title"
                type="text"
                value={baseDesign.representativeTitle ?? ''}
                onChange={(e) =>
                  setBaseDesign({ ...baseDesign, representativeTitle: e.target.value })
                }
                placeholder="Ketua / Kepala Kantor"
                className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
              />
            </div>

            <div>
              <label
                htmlFor="studio-issue-city"
                className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1"
              >
                {t.design.issueCityLabel}
              </label>
              <input
                id="studio-issue-city"
                type="text"
                value={baseDesign.issueCity ?? ''}
                onChange={(e) => setBaseDesign({ ...baseDesign, issueCity: e.target.value })}
                placeholder="Jakarta / Denpasar"
                className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
              />
            </div>

            <div>
              <Select
                id="studio-rep-signature"
                label={t.design.representativeSignatureLabel}
                value={baseDesign.representativeSignatureAssetId || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setBaseDesign((prev) => applySignatureAssetToDesign(prev, null));
                  } else {
                    const found = inlineAssets.find((a) => a.id === val);
                    if (found) {
                      setBaseDesign((prev) => applySignatureAssetToDesign(prev, found));
                    }
                  }
                }}
              >
                <option value="">{t.design.noSignatureOption}</option>
                {inlineAssets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        {/* Official Seal Controls (all standards) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={baseDesign.showSeal}
                onChange={(e) => setBaseDesign({ ...baseDesign, showSeal: e.target.checked })}
                className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
              />
              <span>{t.composer.designSeal}</span>
            </label>

            {baseDesign.sealImageUrl && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setBaseDesign((prev) => applySealAssetToDesign(prev, null))}
                className="inline-flex items-center gap-1 text-xs text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>직인 이미지 해제</span>
              </button>
            )}
          </div>

          {baseDesign.showSeal && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
                  직인 이미지 선택
                </label>
                <select
                  value={baseDesign.sealAssetId || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setBaseDesign((prev) => applySealAssetToDesign(prev, null));
                    } else {
                      const found = inlineAssets.find((a) => a.id === val);
                      if (found) setBaseDesign((prev) => applySealAssetToDesign(prev, found));
                    }
                  }}
                  className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
                >
                  <option value="">텍스트 직인 사용</option>
                  {inlineAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
                  {t.composer.designSealLabel}
                </label>
                <input
                  type="text"
                  value={baseDesign.sealLabel}
                  onChange={(e) => setBaseDesign({ ...baseDesign, sealLabel: e.target.value })}
                  className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Approval Box Controls (KCN & KR only; hidden in id-dinas) */}
        {!isIdDinas && (
          <div className="space-y-3 pt-3 border-t border-[var(--kcn-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={baseDesign.showApprovalBox !== false}
                  onChange={(e) =>
                    setBaseDesign({ ...baseDesign, showApprovalBox: e.target.checked })
                  }
                  className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                />
                <span>{t.design.showApprovalBoxLabel}</span>
              </label>

              {baseDesign.showApprovalBox !== false && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="approval-box-count"
                    className="text-xs text-[var(--kcn-text-muted)]"
                  >
                    {t.design.approvalBoxCount}
                  </label>
                  <select
                    id="approval-box-count"
                    value={baseDesign.approvalBoxLabels?.length || 1}
                    onChange={(e) => {
                      const count = Number(e.target.value);
                      const current = baseDesign.approvalBoxLabels ?? [];
                      const next = Array.from(
                        { length: count },
                        (_, index) => current[index] || `${t.design.approvalBoxTitle} ${index + 1}`
                      );
                      setBaseDesign({ ...baseDesign, approvalBoxLabels: next });
                    }}
                    className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1 text-xs text-[var(--kcn-text)]"
                  >
                    {Array.from({ length: 8 }, (_, index) => index + 1).map((count) => (
                      <option key={count} value={count}>
                        {count}칸
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {baseDesign.showApprovalBox !== false && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(baseDesign.approvalBoxLabels ?? []).map((label, index) => (
                  <input
                    key={index}
                    id={`approval-box-label-${index}`}
                    type="text"
                    value={label}
                    maxLength={24}
                    aria-label={`${t.design.approvalBoxTitle} ${index + 1}`}
                    onChange={(e) => {
                      const next = [...(baseDesign.approvalBoxLabels ?? [])];
                      next[index] = e.target.value;
                      setBaseDesign({ ...baseDesign, approvalBoxLabels: next });
                    }}
                    placeholder={t.design.approvalBoxPlaceholder}
                    className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Paper Background, Typography & Watermark Card */}
      <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[var(--kcn-accent)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
            용지 배경 · 글꼴 · 여백
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
              {t.composer.designFont}
            </label>
            <select
              value={baseDesign.fontStyle}
              onChange={(e) =>
                setBaseDesign({
                  ...baseDesign,
                  fontStyle: e.target.value as DocumentFontStyle,
                })
              }
              className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
            >
              <option value="sans">{t.composer.fontSans}</option>
              <option value="serif">{t.composer.fontSerif}</option>
              <option value="times">{t.composer.fontTimes}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
              {t.design.densityLabel}
            </label>
            <select
              value={baseDesign.density}
              onChange={(e) =>
                setBaseDesign({
                  ...baseDesign,
                  density: e.target.value === 'compact' ? 'compact' : 'standard',
                })
              }
              className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
            >
              <option value="standard">{t.design.densityStandard}</option>
              <option value="compact">{t.design.densityCompact}</option>
            </select>
          </div>

          {activeLayout === 'kcn-standard' && (
            <div>
              <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
                {t.composer.designHeaderStyle}
              </label>
              <select
                value={baseDesign.headerStyle}
                onChange={(e) =>
                  setBaseDesign({
                    ...baseDesign,
                    headerStyle: e.target.value as DocumentHeaderStyle,
                  })
                }
                className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
              >
                <option value="standard">{t.composer.styleStandard}</option>
                <option value="diplomatic">{t.composer.styleDiplomatic}</option>
                <option value="minimal">{t.composer.styleMinimal}</option>
              </select>
            </div>
          )}

          <div className={activeLayout === 'kcn-standard' ? '' : 'sm:col-span-2'}>
            <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
              {t.composer.designWatermark}
            </label>
            <input
              type="text"
              value={baseDesign.watermarkText}
              onChange={(e) => setBaseDesign({ ...baseDesign, watermarkText: e.target.value })}
              placeholder="CONFIDENTIAL"
              className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
            />
          </div>
        </div>

        {/* Full-Page Paper Background */}
        <div className="pt-3 border-t border-[var(--kcn-border)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--kcn-text-muted)]">
              {t.design.backgroundHeading}
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={bgUploadName}
              onChange={(e) => setBgUploadName(e.target.value)}
              placeholder={t.design.uploadNamePlaceholder}
              className="flex-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            />
            <input
              ref={bgFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                onUploadAssetFile(file, 'background', bgUploadName);
              }}
            />
            <button
              type="button"
              disabled={busy}
              title={t.design.uploadBackgroundBtn}
              aria-label={t.design.uploadBackgroundBtn}
              onClick={() => bgFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] text-xs font-semibold hover:bg-[var(--kcn-accent-hover)] disabled:opacity-45 cursor-pointer shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>업로드</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              title={t.design.noBackgroundOption}
              aria-label={t.design.noBackgroundOption}
              onClick={() => setBaseDesign((prev) => applyBackgroundAssetToDesign(prev, null))}
              className={`rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                !baseDesign.backgroundImageUrl
                  ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                  : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] hover:border-[var(--kcn-border-strong)]'
              }`}
            >
              <div className="h-12 rounded border border-dashed border-[var(--kcn-border-strong)] flex items-center justify-center text-[var(--kcn-text-muted)]">
                <Ban className="w-4 h-4" />
              </div>
              <div className="text-[11px] font-medium text-[var(--kcn-text)] mt-1 truncate">
                {t.design.noBackgroundOption}
              </div>
            </button>

            {backgroundAssets.map((asset) => {
              const active = baseDesign.backgroundAssetId === asset.id;
              return (
                <div
                  key={asset.id}
                  className={`rounded-lg border p-2 flex flex-col justify-between gap-1 transition-colors ${
                    active
                      ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                      : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setBaseDesign((prev) => applyBackgroundAssetToDesign(prev, asset))
                    }
                    className="text-left cursor-pointer"
                  >
                    <div className="h-12 rounded border border-[var(--kcn-border)] bg-white overflow-hidden flex items-center justify-center">
                      <img
                        src={asset.dataUrl}
                        alt={asset.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-[var(--kcn-text)] truncate">
                      {asset.name}
                    </span>
                    <button
                      type="button"
                      disabled={busy || (asset.groupCode ?? null) !== groupCode}
                      title={t.common.delete}
                      aria-label={t.common.delete}
                      onClick={() => onRemoveAsset(asset)}
                      className="inline-flex items-center justify-center w-5 h-5 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer shrink-0 disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {baseDesign.backgroundImageUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--kcn-border)]">
              <div className="flex items-center gap-2.5 flex-1 min-w-[160px]">
                <label className="text-xs font-medium text-[var(--kcn-text-muted)] whitespace-nowrap">
                  {t.design.backgroundOpacityLabel}
                </label>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={Math.round((baseDesign.backgroundOpacity ?? 0.15) * 100)}
                  onChange={(e) =>
                    setBaseDesign({
                      ...baseDesign,
                      backgroundOpacity: Number(e.target.value) / 100,
                    })
                  }
                  className="flex-1 accent-[var(--kcn-accent)]"
                />
                <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-muted)] w-9 text-right">
                  {Math.round((baseDesign.backgroundOpacity ?? 0.15) * 100)}%
                </span>
              </div>

              <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1">
                {(
                  [
                    { fit: 'cover', label: t.design.fitCover, icon: Maximize2 },
                    { fit: 'contain', label: t.design.fitContain, icon: Minimize2 },
                    { fit: 'center', label: t.design.fitCenter, icon: Crosshair },
                  ] as const
                ).map(({ fit, label, icon: Icon }) => (
                  <button
                    key={fit}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={(baseDesign.backgroundFit || 'cover') === fit}
                    onClick={() =>
                      setBaseDesign({
                        ...baseDesign,
                        backgroundFit: fit as DesignBackgroundFit,
                      })
                    }
                    className={`inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors cursor-pointer ${
                      (baseDesign.backgroundFit || 'cover') === fit
                        ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                        : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
