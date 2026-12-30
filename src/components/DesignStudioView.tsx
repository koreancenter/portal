import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Ban,
  Check,
  Copy,
  Crosshair,
  ImagePlus,
  Layers,
  LayoutPanelTop,
  ListChecks,
  Maximize2,
  Minimize2,
  PanelBottom,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  DesignAsset,
  DesignAssetCategory,
  DesignBackgroundFit,
  DesignLibrary,
  DesignLogoPosition,
  DesignSectionPreset,
  DocumentDesign,
  DocumentFontStyle,
  DocumentHeaderStyle,
  DocumentLayoutPreset,
  MemberGroup,
} from '../types';
import {
  applyBackgroundAssetToDesign,
  applyFooterPresetToDesign,
  applyHeaderPresetToDesign,
  applySealAssetToDesign,
  applySignatureAssetToDesign,
  NO_SECTION_PRESET_ID,
  normalizeLayoutPreset,
  readAndOptimizeImageFile,
  switchLayoutPresetDesign,
} from '../utils/designAssets';
import { DesignSectionEditor, type DesignSectionEditorHandle } from './DesignSectionEditor';
import { OfficialDocPaper } from './OfficialDocPaper';
import { ScaledA4Preview } from './ScaledA4Preview';
import { Button, PageHeader, Select } from './ui';

interface DesignStudioViewProps {
  t: TranslationDict;
  designLibrary: DesignLibrary;
  groups: MemberGroup[];
  isSuperAdmin: boolean;
  groupCode: string | null;
  onChangeGroupCode: (groupCode: string | null) => void;
  onSavePreset: (
    payload: Partial<DesignSectionPreset> & { type: 'header' | 'footer'; name: string; html: string }
  ) => Promise<DesignSectionPreset>;
  onDeletePreset: (id: string) => Promise<void>;
  onUploadAsset: (payload: {
    groupCode?: string | null;
    name: string;
    category: DesignAssetCategory;
    dataUrl: string;
    mimeType: string;
    width?: number;
    height?: number;
  }) => Promise<DesignAsset>;
  onDeleteAsset: (id: string) => Promise<void>;
  onSaveDefaultDesign: (design: DocumentDesign, groupCode: string | null) => Promise<void>;
  onComposeWithDesign: (design: DocumentDesign, groupCode: string | null) => void;
}

type StudioTab = 'headers' | 'footers' | 'assets' | 'approval' | 'background';

interface PresetDraft {
  id?: string;
  type: 'header' | 'footer';
  name: string;
  description: string;
  html: string;
  logoAssetId: string;
  logoPosition: DesignLogoPosition;
  logoHeightPx: number;
  bgAssetId: string;
  bgOpacity: number;
  bgFit: DesignBackgroundFit;
  bgFullBleed: boolean;
  showDivider: boolean;
  isDefault: boolean;
}

function presetToDraft(preset: DesignSectionPreset): PresetDraft {
  return {
    id: preset.id,
    type: preset.type,
    name: preset.name,
    description: preset.description || '',
    html: preset.html || '<p></p>',
    logoAssetId: preset.logoAssetId || '',
    logoPosition: preset.logoPosition || 'left',
    logoHeightPx: preset.logoHeightPx ?? (preset.type === 'header' ? 48 : 32),
    bgAssetId: preset.bgAssetId || '',
    bgOpacity:
      typeof preset.bgOpacity === 'number' && Number.isFinite(preset.bgOpacity)
        ? preset.bgOpacity
        : 1,
    bgFit: preset.bgFit || 'cover',
    bgFullBleed: preset.bgFullBleed !== false,
    showDivider: preset.showDivider !== false,
    isDefault: Boolean(preset.isDefault),
  };
}

function createEmptyDraft(type: 'header' | 'footer'): PresetDraft {
  return {
    type,
    name: '',
    description: '',
    html:
      type === 'header'
        ? '<h1>한국센터글로벌네트워크</h1><p>Korean Center Global Network · 공식 공문</p>'
        : '<p>서울특별시 종로구 · portal.koreancenter.net</p>',
    logoAssetId: '',
    logoPosition: 'left',
    logoHeightPx: type === 'header' ? 48 : 32,
    bgAssetId: '',
    bgOpacity: 1,
    bgFit: 'cover',
    bgFullBleed: true,
    showDivider: true,
    isDefault: false,
  };
}

export const DesignStudioView: React.FC<DesignStudioViewProps> = ({
  t,
  designLibrary,
  groups,
  isSuperAdmin,
  groupCode,
  onChangeGroupCode,
  onSavePreset,
  onDeletePreset,
  onUploadAsset,
  onDeleteAsset,
  onSaveDefaultDesign,
  onComposeWithDesign,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('headers');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [headerDraft, setHeaderDraft] = useState<PresetDraft>(() => {
    const boundId =
      designLibrary.defaultDesign.headerPresetId ||
      designLibrary.defaultDesign.presetBindings?.[
        normalizeLayoutPreset(designLibrary.defaultDesign.layoutPreset)
      ]?.headerPresetId;
    const def =
      (boundId ? designLibrary.headerPresets.find((p) => p.id === boundId) : undefined) ||
      designLibrary.headerPresets.find((p) => p.isDefault) ||
      designLibrary.headerPresets[0];
    return def ? presetToDraft(def) : createEmptyDraft('header');
  });
  const [footerDraft, setFooterDraft] = useState<PresetDraft>(() => {
    const boundId =
      designLibrary.defaultDesign.footerPresetId ||
      designLibrary.defaultDesign.presetBindings?.[
        normalizeLayoutPreset(designLibrary.defaultDesign.layoutPreset)
      ]?.footerPresetId;
    const def =
      (boundId ? designLibrary.footerPresets.find((p) => p.id === boundId) : undefined) ||
      designLibrary.footerPresets.find((p) => p.isDefault) ||
      designLibrary.footerPresets[0];
    return def ? presetToDraft(def) : createEmptyDraft('footer');
  });

  const [baseDesign, setBaseDesign] = useState<DocumentDesign>(() => ({
    ...designLibrary.defaultDesign,
    headerPresetId: designLibrary.defaultDesign.headerPresetId || NO_SECTION_PRESET_ID,
    footerPresetId: designLibrary.defaultDesign.footerPresetId || NO_SECTION_PRESET_ID,
  }));

  const activeLayout = normalizeLayoutPreset(baseDesign.layoutPreset);
  const isFooterDisabledForLayout = activeLayout === 'id-dinas';

  const handleSwitchLayoutPreset = (nextLayout: DocumentLayoutPreset) => {
    clearMessages();
    const nextDesign = switchLayoutPresetDesign(baseDesign, nextLayout, designLibrary);
    setBaseDesign(nextDesign);
    const nextHeader = nextDesign.headerPresetId
      ? designLibrary.headerPresets.find((p) => p.id === nextDesign.headerPresetId)
      : undefined;
    if (nextHeader) {
      setHeaderDraft(presetToDraft(nextHeader));
    }
    const nextFooter = nextDesign.footerPresetId
      ? designLibrary.footerPresets.find((p) => p.id === nextDesign.footerPresetId)
      : undefined;
    if (nextFooter) {
      setFooterDraft(presetToDraft(nextFooter));
    }
  };

  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<DesignAssetCategory>('logo');
  const [assetFilter, setAssetFilter] = useState<'all' | 'logo' | 'seal' | 'stamp'>('all');
  const [bgUploadName, setBgUploadName] = useState('');

  const headerEditorRef = useRef<DesignSectionEditorHandle>(null);
  const footerEditorRef = useRef<DesignSectionEditorHandle>(null);
  const assetFileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const pendingInsertRef = useRef<{ target: 'header' | 'footer'; asset: DesignAsset } | null>(null);

  useEffect(() => {
    const pending = pendingInsertRef.current;
    if (!pending) return;
    if (pending.target === 'header' && activeTab === 'headers') {
      const timer = window.setTimeout(() => {
        headerEditorRef.current?.insertImage(pending.asset, 48);
        pendingInsertRef.current = null;
      }, 60);
      return () => window.clearTimeout(timer);
    }
    if (pending.target === 'footer' && activeTab === 'footers') {
      const timer = window.setTimeout(() => {
        footerEditorRef.current?.insertImage(pending.asset, 32);
        pendingInsertRef.current = null;
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [activeTab]);

  const inlineAssets = useMemo(
    () => designLibrary.assets.filter((a) => a.category !== 'background'),
    [designLibrary.assets]
  );

  const backgroundAssets = useMemo(
    () => designLibrary.assets.filter((a) => a.category === 'background'),
    [designLibrary.assets]
  );

  const filteredInlineAssets = useMemo(() => {
    if (assetFilter === 'all') return inlineAssets;
    return inlineAssets.filter((a) => a.category === assetFilter);
  }, [inlineAssets, assetFilter]);

  const livePreviewDesign = useMemo<DocumentDesign>(() => {
    const headerLogoAsset = designLibrary.assets.find((a) => a.id === headerDraft.logoAssetId);
    const footerLogoAsset = designLibrary.assets.find((a) => a.id === footerDraft.logoAssetId);
    const headerBgAsset = designLibrary.assets.find((a) => a.id === headerDraft.bgAssetId);
    const footerBgAsset = designLibrary.assets.find((a) => a.id === footerDraft.bgAssetId);
    const useHeaderDraftLive =
      (baseDesign.headerPresetId && baseDesign.headerPresetId === headerDraft.id) ||
      (activeTab === 'headers' && !headerDraft.id);
    const useFooterDraftLive =
      !isFooterDisabledForLayout &&
      ((baseDesign.footerPresetId && baseDesign.footerPresetId === footerDraft.id) ||
        (activeTab === 'footers' && !footerDraft.id));

    return {
      ...baseDesign,
      ...(useHeaderDraftLive
        ? {
            headerPresetId: headerDraft.id,
            customHeaderHtml: headerDraft.html,
            headerLogoUrl: headerLogoAsset?.dataUrl,
            headerLogoPosition: headerDraft.logoPosition,
            headerLogoHeightPx: headerDraft.logoHeightPx,
            headerBgAssetId: headerDraft.bgAssetId || undefined,
            headerBgImageUrl: headerBgAsset?.dataUrl,
            headerBgOpacity: headerDraft.bgOpacity,
            headerBgFit: headerDraft.bgFit,
            headerBgFullBleed: headerDraft.bgFullBleed,
            headerShowDivider: headerDraft.showDivider,
          }
        : {}),
      ...(isFooterDisabledForLayout
        ? {
            footerPresetId: undefined,
            customFooterHtml: undefined,
            footerLogoUrl: undefined,
            footerLogoPosition: undefined,
            footerLogoHeightPx: undefined,
            footerBgAssetId: undefined,
            footerBgImageUrl: undefined,
            footerBgOpacity: undefined,
            footerBgFit: undefined,
            footerBgFullBleed: undefined,
            footerShowDivider: undefined,
          }
        : useFooterDraftLive
          ? {
              footerPresetId: footerDraft.id,
              customFooterHtml: footerDraft.html,
              footerLogoUrl: footerLogoAsset?.dataUrl,
              footerLogoPosition: footerDraft.logoPosition,
              footerLogoHeightPx: footerDraft.logoHeightPx,
              footerBgAssetId: footerDraft.bgAssetId || undefined,
              footerBgImageUrl: footerBgAsset?.dataUrl,
              footerBgOpacity: footerDraft.bgOpacity,
              footerBgFit: footerDraft.bgFit,
              footerBgFullBleed: footerDraft.bgFullBleed,
              footerShowDivider: footerDraft.showDivider,
            }
          : {}),
    };
  }, [baseDesign, headerDraft, footerDraft, designLibrary.assets, activeTab, isFooterDisabledForLayout]);

  const clearMessages = () => {
    setError('');
    setFeedback('');
  };

  const handleSaveSectionPreset = async (draft: PresetDraft) => {
    clearMessages();
    if (!draft.name.trim()) {
      setError('프리셋 이름을 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const logoAsset = designLibrary.assets.find((a) => a.id === draft.logoAssetId);
      const bgAsset = designLibrary.assets.find((a) => a.id === draft.bgAssetId);
      const saved = await onSavePreset({
        id: draft.id,
        type: draft.type,
        name: draft.name.trim(),
        description: draft.description.trim(),
        html: draft.html,
        logoAssetId: draft.logoAssetId || undefined,
        logoUrl: logoAsset?.dataUrl,
        logoPosition: draft.logoPosition,
        logoHeightPx: draft.logoHeightPx,
        bgAssetId: draft.bgAssetId || undefined,
        bgImageUrl: bgAsset?.dataUrl,
        bgOpacity: draft.bgOpacity,
        bgFit: draft.bgFit,
        bgFullBleed: draft.bgFullBleed,
        showDivider: draft.showDivider,
        isDefault: draft.isDefault,
      });
      if (draft.type === 'header') {
        setHeaderDraft(presetToDraft(saved));
        setBaseDesign((prev) => applyHeaderPresetToDesign(prev, saved, designLibrary.assets));
      } else {
        setFooterDraft(presetToDraft(saved));
        if (activeLayout !== 'id-dinas') {
          setBaseDesign((prev) => applyFooterPresetToDesign(prev, saved, designLibrary.assets));
        }
      }
      setFeedback(t.design.presetSavedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '프리셋 저장 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSectionPreset = async (preset: DesignSectionPreset) => {
    clearMessages();
    setBusy(true);
    try {
      await onDeletePreset(preset.id);
      if (preset.type === 'header') {
        const remaining = designLibrary.headerPresets.filter((p) => p.id !== preset.id);
        setHeaderDraft(remaining[0] ? presetToDraft(remaining[0]) : createEmptyDraft('header'));
      } else {
        const remaining = designLibrary.footerPresets.filter((p) => p.id !== preset.id);
        setFooterDraft(remaining[0] ? presetToDraft(remaining[0]) : createEmptyDraft('footer'));
      }
      setFeedback(t.design.presetDeletedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '프리셋 삭제 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateDraft = (draft: PresetDraft) => {
    clearMessages();
    const copy: PresetDraft = {
      ...draft,
      id: undefined,
      name: `${draft.name || (draft.type === 'header' ? '헤더' : '푸터')} (사본)`,
      isDefault: false,
    };
    if (draft.type === 'header') {
      setHeaderDraft(copy);
    } else {
      setFooterDraft(copy);
    }
  };

  const handleAssetFileSelected = async (
    file: File | undefined,
    category: DesignAssetCategory,
    customName: string
  ) => {
    if (!file) return;
    clearMessages();
    setBusy(true);
    try {
      const optimized = await readAndOptimizeImageFile(file, category);
      const cleanDefaultName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || '이미지';
      const uploaded = await onUploadAsset({
        groupCode,
        name: customName.trim() || cleanDefaultName,
        category,
        dataUrl: optimized.dataUrl,
        mimeType: optimized.mimeType,
        width: optimized.width,
        height: optimized.height,
      });
      if (category === 'background') {
        setBgUploadName('');
        setBaseDesign((prev) => applyBackgroundAssetToDesign(prev, uploaded));
      } else {
        setAssetName('');
        if (category === 'seal' && !baseDesign.sealImageUrl) {
          setBaseDesign((prev) => applySealAssetToDesign(prev, uploaded));
        }
      }
      setFeedback(t.design.assetUploadedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '이미지 업로드 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAsset = async (asset: DesignAsset) => {
    clearMessages();
    setBusy(true);
    try {
      await onDeleteAsset(asset.id);
      if (headerDraft.logoAssetId === asset.id) {
        setHeaderDraft((prev) => ({ ...prev, logoAssetId: '' }));
      }
      if (headerDraft.bgAssetId === asset.id) {
        setHeaderDraft((prev) => ({ ...prev, bgAssetId: '' }));
      }
      if (footerDraft.logoAssetId === asset.id) {
        setFooterDraft((prev) => ({ ...prev, logoAssetId: '' }));
      }
      if (footerDraft.bgAssetId === asset.id) {
        setFooterDraft((prev) => ({ ...prev, bgAssetId: '' }));
      }
      if (baseDesign.sealAssetId === asset.id) {
        setBaseDesign((prev) => applySealAssetToDesign(prev, null));
      }
      if (baseDesign.backgroundAssetId === asset.id) {
        setBaseDesign((prev) => applyBackgroundAssetToDesign(prev, null));
      }
      setFeedback(t.design.assetDeletedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '이미지 삭제 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSealAndSave = async (asset: DesignAsset | null) => {
    clearMessages();
    const next = applySealAssetToDesign(livePreviewDesign, asset);
    setBaseDesign(next);
    setBusy(true);
    try {
      await onSaveDefaultDesign(next, groupCode);
      setFeedback(t.design.defaultDesignSavedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDefaultDesignClick = async () => {
    clearMessages();
    setBusy(true);
    try {
      await onSaveDefaultDesign(livePreviewDesign, groupCode);
      setFeedback(t.design.defaultDesignSavedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '기본 디자인 저장 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsertAssetIntoSection = (target: 'header' | 'footer', asset: DesignAsset) => {
    pendingInsertRef.current = { target, asset };
    setActiveTab(target === 'header' ? 'headers' : 'footers');
  };

  const iconBtnBase =
    'inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] disabled:opacity-45 transition-colors cursor-pointer shrink-0';

  const iconBtnPrimary =
    'inline-flex items-center justify-center rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-45 transition-colors cursor-pointer shrink-0';

  const canManagePreset = (preset: DesignSectionPreset) =>
    (preset.groupCode ?? null) === groupCode;
  const canSaveDraft = (draft: PresetDraft) => {
    if (!draft.id) return true;
    const presets = draft.type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const existing = presets.find((preset) => preset.id === draft.id);
    return Boolean(existing && canManagePreset(existing));
  };

  const renderSectionPresetEditor = (type: 'header' | 'footer') => {
    const presets = type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const draft = type === 'header' ? headerDraft : footerDraft;
    const setDraft = type === 'header' ? setHeaderDraft : setFooterDraft;
    const editorRef = type === 'header' ? headerEditorRef : footerEditorRef;
    const newLabel = type === 'header' ? t.design.newHeaderBtn : t.design.newFooterBtn;

    const standardGuidance =
      activeLayout === 'kr-official'
        ? type === 'header'
          ? '한국 표준 시행문 — 헤더에는 기관명·로고만 배치하고, 회사 정보(주소·연락처)는 푸터에서 관리하세요.'
          : '한국 표준 시행문 — 회사 정보(주소·전화·이메일·웹사이트)는 이 푸터 영역에 작성하며, 시행번호 아래에 출력됩니다.'
        : activeLayout === 'id-dinas'
          ? type === 'header'
            ? '인도네시아 표준 (Surat Dinas) — 로고·기관명·주소·연락처 등 회사 정보 전체를 헤더(Kop Surat)에 작성하세요.'
            : '인도네시아 표준 (Surat Dinas)에서는 푸터 회사 정보가 출력되지 않습니다. (서명·직인·Tembusan만 표시)'
          : 'KCN 공용 표준 — 헤더와 푸터를 자유롭게 구성하며, 각 표준별로 독립된 프리셋이 저장됩니다.';

    return (
      <div className="space-y-4">
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
            activeLayout === 'id-dinas' && type === 'footer'
              ? 'border-[var(--kcn-warn)]/40 bg-[var(--kcn-warn)]/10 text-[var(--kcn-text)]'
              : 'border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-text-muted)]'
          }`}
        >
          {standardGuidance}
        </div>

        {/* Preset List */}
        <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
              {type === 'header' ? t.design.presetListHeaders : t.design.presetListFooters}
              <span className="ml-1.5 font-mono text-xs text-[var(--kcn-text-subtle)] tabular-nums">
                {presets.length}
              </span>
            </h2>
            <button
              type="button"
              title={newLabel}
              aria-label={newLabel}
              onClick={() => {
                clearMessages();
                setDraft(createEmptyDraft(type));
              }}
              className={`${iconBtnBase} w-8 h-8`}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="divide-y divide-[var(--kcn-border)] rounded-lg border border-[var(--kcn-border)] overflow-hidden">
            {presets.map((preset) => {
              const selected = draft.id === preset.id;
              const canManage = canManagePreset(preset);
              return (
                <div
                  key={preset.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                    selected
                      ? 'bg-[var(--kcn-accent-soft)]'
                      : 'bg-[var(--kcn-bg)] hover:bg-[var(--kcn-surface-alt)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      clearMessages();
                      setDraft(presetToDraft(preset));
                      if (type === 'header') {
                        setBaseDesign((prev) =>
                          applyHeaderPresetToDesign(prev, preset, designLibrary.assets)
                        );
                      } else if (activeLayout !== 'id-dinas') {
                        setBaseDesign((prev) =>
                          applyFooterPresetToDesign(prev, preset, designLibrary.assets)
                        );
                      }
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                  >
                    <span
                      className={`text-sm font-medium truncate ${
                        selected ? 'text-[var(--kcn-accent)] font-semibold' : 'text-[var(--kcn-text)]'
                      }`}
                    >
                      {preset.name}
                    </span>
                    {preset.isDefault && (
                      <Check
                        className="w-3.5 h-3.5 text-[var(--kcn-ok)] shrink-0"
                        aria-label={t.design.presetDefaultBadge}
                      />
                    )}
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title={t.design.duplicatePresetBtn}
                      aria-label={t.design.duplicatePresetBtn}
                      onClick={() => handleDuplicateDraft(presetToDraft(preset))}
                      className="inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface)] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {presets.length > 1 && (
                      <button
                        type="button"
                        title={t.design.deletePresetBtn}
                        aria-label={t.design.deletePresetBtn}
                        disabled={busy || !canManage}
                        onClick={() => handleDeleteSectionPreset(preset)}
                        className="inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] hover:bg-[var(--kcn-surface)] cursor-pointer disabled:opacity-45"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Active Preset Editor */}
        <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
              {t.design.presetNameLabel}
            </label>
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder={t.design.presetNamePlaceholder}
              className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            />
          </div>

          {/* Logo & Position */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                  {t.design.sectionLogoLabel}
                </label>
                <select
                  value={draft.logoAssetId}
                  onChange={(e) => setDraft({ ...draft, logoAssetId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                >
                  <option value="">{t.design.noLogoOption}</option>
                  {inlineAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="shrink-0">
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                  {t.design.logoPositionLabel}
                </label>
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1">
                  {(
                    [
                      { pos: 'left', label: t.design.posLeft, icon: AlignLeft },
                      { pos: 'center', label: t.design.posCenter, icon: AlignCenter },
                      { pos: 'right', label: t.design.posRight, icon: AlignRight },
                    ] as const
                  ).map(({ pos, label, icon: Icon }) => (
                    <button
                      key={pos}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={draft.logoPosition === pos}
                      onClick={() => setDraft({ ...draft, logoPosition: pos })}
                      className={`inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors cursor-pointer ${
                        draft.logoPosition === pos
                          ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                          : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {draft.logoAssetId && (
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-[var(--kcn-text-muted)] whitespace-nowrap">
                  {t.design.logoHeightLabel}
                </label>
                <input
                  type="range"
                  min={24}
                  max={120}
                  step={2}
                  value={draft.logoHeightPx}
                  onChange={(e) => setDraft({ ...draft, logoHeightPx: Number(e.target.value) })}
                  className="flex-1 accent-[var(--kcn-accent)]"
                />
                <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-muted)] w-11 text-right">
                  {draft.logoHeightPx}px
                </span>
              </div>
            )}
          </div>

          {/* Section Background Image (Opacity, Fit, Full-Bleed) */}
          <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                  {type === 'header' ? '헤더 배경 이미지' : '푸터 배경 이미지'}
                </label>
                <select
                  aria-label={type === 'header' ? '헤더 배경 이미지' : '푸터 배경 이미지'}
                  value={draft.bgAssetId}
                  onChange={(e) => setDraft({ ...draft, bgAssetId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                >
                  <option value="">{t.design.noBackgroundOption}</option>
                  {designLibrary.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.category === 'background' ? '배경' : a.category})
                    </option>
                  ))}
                </select>
              </div>

              {draft.bgAssetId && (
                <div className="shrink-0">
                  <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                    비율 맞춤
                  </label>
                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1">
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
                        aria-pressed={draft.bgFit === fit}
                        onClick={() => setDraft({ ...draft, bgFit: fit })}
                        className={`inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors cursor-pointer ${
                          draft.bgFit === fit
                            ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                            : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-bg)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {draft.bgAssetId && (
              <div className="space-y-2.5 pt-1 border-t border-[var(--kcn-border)]">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-[var(--kcn-text-muted)] whitespace-nowrap">
                    {t.design.backgroundOpacityLabel}
                  </label>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={1}
                    value={Math.round(draft.bgOpacity * 100)}
                    onChange={(e) =>
                      setDraft({ ...draft, bgOpacity: Number(e.target.value) / 100 })
                    }
                    className="flex-1 accent-[var(--kcn-accent)]"
                  />
                  <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-muted)] w-10 text-right">
                    {Math.round(draft.bgOpacity * 100)}%
                  </span>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.bgFullBleed}
                    onChange={(e) => setDraft({ ...draft, bgFullBleed: e.target.checked })}
                    className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                  />
                  <span>PDF 여백 없이 용지 끝까지 꽉 채우기</span>
                </label>
              </div>
            )}
          </div>

          {/* Rich Editor */}
          <DesignSectionEditor
            key={type}
            ref={editorRef}
            t={t}
            value={draft.html}
            onChange={(html) => setDraft({ ...draft, html })}
            placeholder={
              type === 'header'
                ? t.design.editorHeaderPlaceholder
                : t.design.editorFooterPlaceholder
            }
            fontStyle={baseDesign.fontStyle}
            insertableAssets={inlineAssets}
            ariaLabel={type === 'header' ? 'Header rich text editor' : 'Footer rich text editor'}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showDivider}
                  onChange={(e) => setDraft({ ...draft, showDivider: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                />
                <span>{t.design.showDividerLabel}</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isDefault}
                  disabled={!canSaveDraft(draft)}
                  onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                />
                <span>{t.design.setAsDefaultLabel}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={busy || !canSaveDraft(draft)}
              title={t.design.savePresetBtn}
              aria-label={t.design.savePresetBtn}
              onClick={() => handleSaveSectionPreset(draft)}
              className={`${iconBtnPrimary} w-9 h-9`}
            >
              <Save className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.design.title}
        actions={
          <>
          <label className="flex items-center gap-2 text-xs text-[var(--kcn-text-muted)]">
            <span>{t.design.groupScopeLabel}</span>
            <select
              aria-label={t.design.groupScopeLabel}
              value={groupCode ?? '__shared__'}
              onChange={(event) =>
                onChangeGroupCode(event.target.value === '__shared__' ? null : event.target.value)
              }
              className="max-w-[220px] rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2.5 py-2 text-sm text-[var(--kcn-text)]"
            >
              {isSuperAdmin && <option value="__shared__">{t.design.sharedLibraryOption}</option>}
              {groups.map((group) => (
                <option key={group.code} value={group.code}>
                  {group.name} ({group.code})
                </option>
              ))}
            </select>
          </label>
          {/* 4-Tab Icon Segmented Control */}
          <div
            role="tablist"
            aria-label={t.design.title}
            className="flex flex-wrap items-center gap-1"
          >
            {(
              [
                { id: 'headers', label: t.design.tabHeaders, icon: LayoutPanelTop },
                { id: 'footers', label: t.design.tabFooters, icon: PanelBottom },
                { id: 'assets', label: t.design.tabAssets, icon: Stamp },
                { id: 'approval', label: t.design.approvalDesignerTab, icon: ListChecks },
                { id: 'background', label: t.design.tabBackground, icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                role="tab"
                type="button"
                aria-selected={activeTab === id}
                title={label}
                aria-label={label}
                variant="ghost"
                size="md"
                className="aria-selected:bg-[var(--kcn-accent-soft)] aria-selected:text-[var(--kcn-accent)]"
                onClick={() => {
                  clearMessages();
                  setActiveTab(id);
                }}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={busy}
            title={t.design.saveDefaultDesignBtn}
            aria-label={t.design.saveDefaultDesignBtn}
            onClick={handleSaveDefaultDesignClick}
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            {t.design.saveDefaultDesignBtn}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => onComposeWithDesign(livePreviewDesign, groupCode)}
          >
            <PenLine className="w-4 h-4" aria-hidden="true" />
            {t.design.useInComposerBtn}
          </Button>
          </>
        }
      />

      {groupCode && (
        <p className="text-xs text-[var(--kcn-text-muted)]">
          {t.design.sharedReadOnlyNotice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--kcn-danger)]">
          {error}
        </p>
      )}
      {feedback && (
        <p role="status" className="text-xs font-medium text-[var(--kcn-ok)]">
          {feedback}
        </p>
      )}

      {/* Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Controls & Editors */}
        <div className="xl:col-span-6 space-y-4">
          {activeTab === 'headers' && renderSectionPresetEditor('header')}
          {activeTab === 'footers' && renderSectionPresetEditor('footer')}

          {/* TAB 3: Logos · Seals · Stamps */}
          {activeTab === 'assets' && (
            <div className="space-y-4">
              {/* Upload Row */}
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
                  {t.design.assetsHeading}
                </h2>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    placeholder={t.design.uploadNamePlaceholder}
                    className="flex-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  />
                  <select
                    aria-label={t.design.uploadCategoryLabel}
                    value={assetCategory === 'background' ? 'logo' : assetCategory}
                    onChange={(e) => setAssetCategory(e.target.value as DesignAssetCategory)}
                    className="sm:w-32 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  >
                    <option value="logo">{t.design.catLogo}</option>
                    <option value="seal">{t.design.catSeal}</option>
                    <option value="stamp">{t.design.catStamp}</option>
                  </select>

                  <input
                    ref={assetFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      handleAssetFileSelected(
                        file,
                        assetCategory === 'background' ? 'logo' : assetCategory,
                        assetName
                      );
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    title={t.design.uploadFileBtn}
                    aria-label={t.design.uploadFileBtn}
                    onClick={() => assetFileInputRef.current?.click()}
                    className={`${iconBtnPrimary} w-full sm:w-10 h-9`}
                  >
                    <Upload className="w-4 h-4" />
                  </button>
                </div>
              </section>

              {/* Official Seal & Approval Box Settings */}
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--kcn-text)]">
                    {t.design.sealSettingsHeading}
                  </h3>
                  {baseDesign.sealImageUrl && (
                    <button
                      type="button"
                      disabled={busy}
                      title={t.design.clearSealImageBtn}
                      aria-label={t.design.clearSealImageBtn}
                      onClick={() => handleAssignSealAndSave(null)}
                      className={`${iconBtnBase} w-7 h-7`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={baseDesign.showSeal}
                      onChange={(e) => setBaseDesign({ ...baseDesign, showSeal: e.target.checked })}
                      className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                    />
                    <span>{t.composer.designSeal}</span>
                  </label>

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
              </section>

              {/* Asset Library Grid */}
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1">
                    {(
                      [
                        { id: 'all', label: t.design.catAll },
                        { id: 'logo', label: t.design.catLogo },
                        { id: 'seal', label: t.design.catSeal },
                        { id: 'stamp', label: t.design.catStamp },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAssetFilter(f.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          assetFilter === f.id
                            ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                            : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-subtle)]">
                    {filteredInlineAssets.length}
                  </span>
                </div>

                {filteredInlineAssets.length === 0 ? (
                  <p className="text-xs text-[var(--kcn-text-muted)] py-6 text-center">
                    {t.common.empty}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredInlineAssets.map((asset) => {
                      const isActiveSeal = baseDesign.sealAssetId === asset.id;
                      return (
                        <div
                          key={asset.id}
                          className={`rounded-lg border p-2.5 flex items-center gap-3 transition-colors ${
                            isActiveSeal
                              ? 'border-[var(--kcn-ok)] bg-[var(--kcn-bg)]'
                              : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)]'
                          }`}
                        >
                          <div className="w-11 h-11 rounded-md border border-[var(--kcn-border)] bg-white p-1 flex items-center justify-center shrink-0">
                            <img
                              src={asset.dataUrl}
                              alt={asset.name}
                              referrerPolicy="no-referrer"
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="text-xs font-semibold text-[var(--kcn-text)] truncate">
                              {asset.name}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                title={
                                  isActiveSeal
                                    ? t.design.assignedAsSealLabel
                                    : t.design.assignAsSealBtn
                                }
                                aria-label={
                                  isActiveSeal
                                    ? t.design.assignedAsSealLabel
                                    : t.design.assignAsSealBtn
                                }
                                onClick={() => handleAssignSealAndSave(asset)}
                                className={`inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md border transition-colors cursor-pointer ${
                                  isActiveSeal
                                    ? 'border-[var(--kcn-ok)] text-[var(--kcn-ok)] bg-[var(--kcn-surface)]'
                                    : 'border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)]'
                                }`}
                              >
                                <Stamp className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                title={t.design.insertToHeaderBtn}
                                aria-label={t.design.insertToHeaderBtn}
                                onClick={() => handleInsertAssetIntoSection('header', asset)}
                                className="inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
                              >
                                <LayoutPanelTop className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                title={t.design.insertToFooterBtn}
                                aria-label={t.design.insertToFooterBtn}
                                onClick={() => handleInsertAssetIntoSection('footer', asset)}
                                className="inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
                              >
                                <PanelBottom className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={busy || (asset.groupCode ?? null) !== groupCode}
                                title={t.common.delete}
                                aria-label={t.common.delete}
                                onClick={() => handleRemoveAsset(asset)}
                                className="ml-auto inline-flex items-center justify-center w-9 h-9 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer disabled:opacity-45"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: Approval Box Designer */}
          {activeTab === 'approval' && (
            <div className="space-y-4">
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
                      {t.design.approvalDesignerHeading}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--kcn-text-muted)]">
                      {t.design.approvalDesignerDescription}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer shrink-0">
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
                </div>

                <div className="max-w-[220px]">
                  <label
                    htmlFor="approval-box-count"
                    className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1"
                  >
                    {t.design.approvalBoxCount}
                  </label>
                  <select
                    id="approval-box-count"
                    value={baseDesign.approvalBoxLabels?.length || 1}
                    onChange={(e) => {
                      const count = Number(e.target.value);
                      const current = baseDesign.approvalBoxLabels ?? [];
                      const next = Array.from({ length: count }, (_, index) =>
                        current[index] || `${t.design.approvalBoxTitle} ${index + 1}`
                      );
                      setBaseDesign({ ...baseDesign, approvalBoxLabels: next });
                    }}
                    disabled={baseDesign.showApprovalBox === false}
                    className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] disabled:opacity-50"
                  >
                    {Array.from({ length: 8 }, (_, index) => index + 1).map((count) => (
                      <option key={count} value={count}>{count}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(baseDesign.approvalBoxLabels ?? []).map((label, index) => (
                    <div key={index}>
                      <label
                        htmlFor={`approval-box-label-${index}`}
                        className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1"
                      >
                        {t.design.approvalBoxTitle} {index + 1}
                      </label>
                      <input
                        id={`approval-box-label-${index}`}
                        type="text"
                        value={label}
                        maxLength={24}
                        disabled={baseDesign.showApprovalBox === false}
                        onChange={(e) => {
                          const next = [...(baseDesign.approvalBoxLabels ?? [])];
                          next[index] = e.target.value;
                          setBaseDesign({ ...baseDesign, approvalBoxLabels: next });
                        }}
                        placeholder={t.design.approvalBoxPlaceholder}
                        className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] disabled:opacity-50 focus:outline-none focus:border-[var(--kcn-accent)]"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || baseDesign.showApprovalBox === false}
                    onClick={handleSaveDefaultDesignClick}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--kcn-accent)] px-3.5 py-2 text-sm font-semibold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    {t.design.saveDefaultDesignBtn}
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: Background & Base Style */}
          {activeTab === 'background' && (
            <div className="space-y-4">
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3.5">
                <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
                  {t.design.backgroundHeading}
                </h2>

                {/* Upload Background Row */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={bgUploadName}
                    onChange={(e) => setBgUploadName(e.target.value)}
                    placeholder={t.design.uploadNamePlaceholder}
                    className="flex-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  />
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      handleAssetFileSelected(file, 'background', bgUploadName);
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    title={t.design.uploadBackgroundBtn}
                    aria-label={t.design.uploadBackgroundBtn}
                    onClick={() => bgFileInputRef.current?.click()}
                    className={`${iconBtnPrimary} w-10 h-9`}
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>
                </div>

                {/* Registered Background Gallery */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    title={t.design.noBackgroundOption}
                    aria-label={t.design.noBackgroundOption}
                    onClick={() => setBaseDesign((prev) => applyBackgroundAssetToDesign(prev, null))}
                    className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      !baseDesign.backgroundImageUrl
                        ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                        : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] hover:border-[var(--kcn-border-strong)]'
                    }`}
                  >
                    <div className="h-14 rounded border border-dashed border-[var(--kcn-border-strong)] flex items-center justify-center text-[var(--kcn-text-muted)]">
                      <Ban className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-medium text-[var(--kcn-text)] mt-1.5 truncate">
                      {t.design.noBackgroundOption}
                    </div>
                  </button>

                  {backgroundAssets.map((asset) => {
                    const active = baseDesign.backgroundAssetId === asset.id;
                    return (
                      <div
                        key={asset.id}
                        className={`rounded-lg border p-2.5 flex flex-col justify-between gap-1.5 transition-colors ${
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
                          <div className="h-14 rounded border border-[var(--kcn-border)] bg-white overflow-hidden flex items-center justify-center">
                            <img
                              src={asset.dataUrl}
                              alt={asset.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        </button>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-medium text-[var(--kcn-text)] truncate">
                            {asset.name}
                          </span>
                          <button
                            type="button"
                            disabled={busy || (asset.groupCode ?? null) !== groupCode}
                            title={t.common.delete}
                            aria-label={t.common.delete}
                            onClick={() => handleRemoveAsset(asset)}
                            className="inline-flex items-center justify-center w-6 h-6 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Background Opacity & Placement */}
                {baseDesign.backgroundImageUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--kcn-border)]">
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
              </section>

              {/* Base Style */}
              <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--kcn-text)]">
                    {t.design.baseStyleHeading}
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    title={t.design.saveDefaultDesignBtn}
                    aria-label={t.design.saveDefaultDesignBtn}
                    onClick={handleSaveDefaultDesignClick}
                    className={`${iconBtnPrimary} w-8 h-8`}
                  >
                    <Save className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <Select
                      id="studio-layout-preset"
                      label={t.design.layoutPresetLabel}
                      value={activeLayout}
                      onChange={(e) =>
                        handleSwitchLayoutPreset(normalizeLayoutPreset(e.target.value))
                      }
                      options={[
                        { value: 'kcn-standard', label: t.design.layoutPresetKcn },
                        { value: 'kr-official', label: t.design.layoutPresetKr },
                        { value: 'id-dinas', label: t.design.layoutPresetId },
                      ]}
                    />
                  </div>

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

                  <div>
                    <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1">
                      {t.composer.designWatermark}
                    </label>
                    <input
                      type="text"
                      value={baseDesign.watermarkText}
                      onChange={(e) =>
                        setBaseDesign({ ...baseDesign, watermarkText: e.target.value })
                      }
                      placeholder="CONFIDENTIAL"
                      className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)]"
                    />
                  </div>
                </div>

                {/* Representative & Issue Profile (used automatically by id-dinas preset) */}
                <div className="pt-3 border-t border-[var(--kcn-border)] space-y-3">
                  <h3 className="text-xs font-semibold text-[var(--kcn-text-muted)]">
                    {t.design.representativeProfileHeading}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                        onChange={(e) =>
                          setBaseDesign({ ...baseDesign, issueCity: e.target.value })
                        }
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
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Right: Sticky Minimal Live A4 Preview */}
        <div className="xl:col-span-6 xl:sticky xl:top-20 space-y-3">
          <div className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Select
                aria-label={t.design.layoutPresetLabel}
                value={activeLayout}
                onChange={(e) =>
                  handleSwitchLayoutPreset(e.target.value as DocumentLayoutPreset)
                }
                className="px-2.5 py-1.5 text-xs"
                options={[
                  { value: 'kcn-standard', label: t.design.layoutPresetKcn },
                  { value: 'kr-official', label: t.design.layoutPresetKr },
                  { value: 'id-dinas', label: t.design.layoutPresetId },
                ]}
              />

              <select
                aria-label={t.design.selectHeaderPreset}
                value={
                  !baseDesign.headerPresetId || baseDesign.headerPresetId === NO_SECTION_PRESET_ID
                    ? ''
                    : baseDesign.headerPresetId
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setBaseDesign((prev) =>
                      applyHeaderPresetToDesign(prev, null, designLibrary.assets)
                    );
                  } else {
                    const found = designLibrary.headerPresets.find((p) => p.id === val);
                    if (found) {
                      setHeaderDraft(presetToDraft(found));
                      setBaseDesign((prev) =>
                        applyHeaderPresetToDesign(prev, found, designLibrary.assets)
                      );
                    }
                  }
                }}
                className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)]"
              >
                <option value="">{t.design.legacyHeaderOption}</option>
                {designLibrary.headerPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                aria-label={t.design.selectFooterPreset}
                disabled={isFooterDisabledForLayout}
                value={
                  isFooterDisabledForLayout ||
                  !baseDesign.footerPresetId ||
                  baseDesign.footerPresetId === NO_SECTION_PRESET_ID
                    ? ''
                    : baseDesign.footerPresetId
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setBaseDesign((prev) =>
                      applyFooterPresetToDesign(prev, null, designLibrary.assets)
                    );
                  } else {
                    const found = designLibrary.footerPresets.find((p) => p.id === val);
                    if (found) {
                      setFooterDraft(presetToDraft(found));
                      setBaseDesign((prev) =>
                        applyFooterPresetToDesign(prev, found, designLibrary.assets)
                      );
                    }
                  }
                }}
                className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] disabled:opacity-50"
              >
                <option value="">
                  {isFooterDisabledForLayout ? '푸터 미사용 (Surat Dinas)' : t.design.legacyFooterOption}
                </option>
                {!isFooterDisabledForLayout &&
                  designLibrary.footerPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-2 border-t border-[var(--kcn-border)]">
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

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={baseDesign.showSeal}
                  onChange={(e) => setBaseDesign({ ...baseDesign, showSeal: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
                />
                <span>{t.composer.designSeal}</span>
              </label>
            </div>
          </div>

          <ScaledA4Preview>
            <OfficialDocPaper
              paper={t.paper}
              docNumber="KCN-HQ-2026-0001"
              title="2026 하반기 글로벌 네트워크 정례 협의회 개최 협조 요청"
              senderName="운영사무국"
              senderOrg={baseDesign.organizationTitle || '한국센터글로벌네트워크'}
              recipientName="지부장 귀하"
              recipientOrg="전 세계 KCN 회원 지부"
              ccLine="각 지부 사무국"
              securityLevel="internal"
              bodyHtml="<p>1. 귀 기관(지부)의 무궁한 발전을 기원합니다.</p><p>2. 본부 및 해외 지부 간 협력 강화를 위해 아래와 같이 정례 협의회를 개최하오니 참석 명단을 회신하여 주시기 바랍니다.</p><p>끝.</p>"
              design={livePreviewDesign}
              documentStatus="approved"
              approvalSteps={(baseDesign.approvalBoxLabels ?? []).map((roleLabel, index) => ({
                order: index + 1,
                roleLabel,
                approverId: `preview-${index + 1}`,
                approverName: ['담당자', '팀장', '본부장', '대표', '—'][index] ?? '—',
                status: 'approved',
                actedAt: new Date().toISOString(),
              }))}
            />
          </ScaledA4Preview>
        </div>
      </div>
    </div>
  );
};
