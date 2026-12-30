import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Crosshair,
  FolderOpen,
  ImagePlus,
  Layers,
  LayoutPanelTop,
  Maximize2,
  Minimize2,
  PanelBottom,
  Pencil,
  PenLine,
  Plus,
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
  DocumentLayoutPreset,
  MemberGroup,
} from '../types';
import {
  applyBackgroundAssetToDesign,
  applyFooterPresetToDesign,
  applyHeaderPresetToDesign,
  applySealAssetToDesign,
  NO_SECTION_PRESET_ID,
  normalizeLayoutPreset,
  readAndOptimizeImageFile,
  switchLayoutPresetDesign,
} from '../utils/designAssets';
import { DesignAssemblyPanel } from './DesignAssemblyPanel';
import { DesignSectionEditor, type DesignSectionEditorHandle } from './DesignSectionEditor';
import { OfficialDocPaper } from './OfficialDocPaper';
import { ScaledA4Preview } from './ScaledA4Preview';
import { Badge, Button, PageHeader } from './ui';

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

type StudioMode = 'assembly' | 'library';
type LibraryTab = 'headers' | 'footers' | 'assets';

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

function createEmptyDraft(type: 'header' | 'footer', activeLayout: DocumentLayoutPreset): PresetDraft {
  const defaultHeaderHtml =
    activeLayout === 'id-dinas'
      ? '<h2 style="text-align: center">PT. KOREAN CENTER INDONESIA</h2><p style="text-align: center">Jl. Contoh No. 1, Jakarta · Telp. +62-21-0000-0000</p>'
      : activeLayout === 'kr-official'
        ? '<h1 style="text-align: center">한국센터글로벌네트워크</h1>'
        : '<h1>한국센터글로벌네트워크</h1><p>Korean Center Global Network · 공식 공문</p>';
  return {
    type,
    name: '',
    description: '',
    html:
      type === 'header'
        ? defaultHeaderHtml
        : '<p>서울특별시 종로구 · portal.koreancenter.net</p>',
    logoAssetId: '',
    logoPosition: activeLayout === 'kr-official' ? 'center' : 'left',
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
  const [studioMode, setStudioMode] = useState<StudioMode>('assembly');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('headers');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [baseDesign, setBaseDesign] = useState<DocumentDesign>(() => ({
    ...designLibrary.defaultDesign,
    headerPresetId: designLibrary.defaultDesign.headerPresetId || NO_SECTION_PRESET_ID,
    footerPresetId: designLibrary.defaultDesign.footerPresetId || NO_SECTION_PRESET_ID,
  }));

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
    return def
      ? presetToDraft(def)
      : createEmptyDraft('header', normalizeLayoutPreset(designLibrary.defaultDesign.layoutPreset));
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
    return def
      ? presetToDraft(def)
      : createEmptyDraft('footer', normalizeLayoutPreset(designLibrary.defaultDesign.layoutPreset));
  });

  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<DesignAssetCategory>('logo');
  const [assetFilter, setAssetFilter] = useState<'all' | 'logo' | 'seal' | 'stamp' | 'background'>('all');
  const [bgUploadName, setBgUploadName] = useState('');

  const headerEditorRef = useRef<DesignSectionEditorHandle>(null);
  const footerEditorRef = useRef<DesignSectionEditorHandle>(null);
  const assetFileInputRef = useRef<HTMLInputElement>(null);
  const inlineLogoUploadRef = useRef<HTMLInputElement>(null);
  const inlineBgUploadRef = useRef<HTMLInputElement>(null);
  const inlineUploadTargetRef = useRef<{ section: 'header' | 'footer'; slot: 'logo' | 'bg' } | null>(null);
  const pendingInsertRef = useRef<{ target: 'header' | 'footer'; asset: DesignAsset } | null>(null);

  const activeLayout = normalizeLayoutPreset(baseDesign.layoutPreset);
  const isFooterDisabledForLayout = activeLayout === 'id-dinas';

  useEffect(() => {
    const pending = pendingInsertRef.current;
    if (!pending || studioMode !== 'library') return;
    if (pending.target === 'header' && libraryTab === 'headers') {
      const timer = window.setTimeout(() => {
        headerEditorRef.current?.insertImage(pending.asset, 48);
        pendingInsertRef.current = null;
      }, 60);
      return () => window.clearTimeout(timer);
    }
    if (pending.target === 'footer' && libraryTab === 'footers') {
      const timer = window.setTimeout(() => {
        footerEditorRef.current?.insertImage(pending.asset, 32);
        pendingInsertRef.current = null;
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [studioMode, libraryTab]);

  const inlineAssets = useMemo(
    () => designLibrary.assets.filter((a) => a.category !== 'background'),
    [designLibrary.assets]
  );

  const backgroundAssets = useMemo(
    () => designLibrary.assets.filter((a) => a.category === 'background'),
    [designLibrary.assets]
  );

  const filteredAssets = useMemo(() => {
    if (assetFilter === 'all') return designLibrary.assets;
    return designLibrary.assets.filter((a) => a.category === assetFilter);
  }, [designLibrary.assets, assetFilter]);

  const isPresetDraftDirty = (draft: PresetDraft): boolean => {
    if (!draft.id) return Boolean(draft.name.trim());
    const list = draft.type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const saved = list.find((p) => p.id === draft.id);
    if (!saved) return true;
    const baseline = presetToDraft(saved);
    return JSON.stringify(draft) !== JSON.stringify(baseline);
  };

  const headerDraftDirty = isPresetDraftDirty(headerDraft);
  const footerDraftDirty = isPresetDraftDirty(footerDraft);

  const hasUnsavedDesignChanges = useMemo(() => {
    const savedNorm = {
      ...designLibrary.defaultDesign,
      headerPresetId: designLibrary.defaultDesign.headerPresetId || NO_SECTION_PRESET_ID,
      footerPresetId: designLibrary.defaultDesign.footerPresetId || NO_SECTION_PRESET_ID,
    };
    return (
      JSON.stringify(baseDesign) !== JSON.stringify(savedNorm) ||
      headerDraftDirty ||
      footerDraftDirty
    );
  }, [baseDesign, designLibrary.defaultDesign, headerDraftDirty, footerDraftDirty]);

  const livePreviewDesign = useMemo<DocumentDesign>(() => {
    const headerLogoAsset = designLibrary.assets.find((a) => a.id === headerDraft.logoAssetId);
    const footerLogoAsset = designLibrary.assets.find((a) => a.id === footerDraft.logoAssetId);
    const headerBgAsset = designLibrary.assets.find((a) => a.id === headerDraft.bgAssetId);
    const footerBgAsset = designLibrary.assets.find((a) => a.id === footerDraft.bgAssetId);

    const isEditingHeader = studioMode === 'library' && libraryTab === 'headers';
    const isEditingFooter = studioMode === 'library' && libraryTab === 'footers';

    const useHeaderDraftLive =
      (baseDesign.headerPresetId && baseDesign.headerPresetId === headerDraft.id) ||
      (isEditingHeader && !headerDraft.id);
    const useFooterDraftLive =
      !isFooterDisabledForLayout &&
      ((baseDesign.footerPresetId && baseDesign.footerPresetId === footerDraft.id) ||
        (isEditingFooter && !footerDraft.id));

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
            footerPresetId: NO_SECTION_PRESET_ID,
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
  }, [
    baseDesign,
    headerDraft,
    footerDraft,
    designLibrary.assets,
    studioMode,
    libraryTab,
    isFooterDisabledForLayout,
  ]);

  const clearMessages = () => {
    setError('');
    setFeedback('');
  };

  const handleSwitchLayoutPreset = (nextLayout: DocumentLayoutPreset) => {
    clearMessages();
    const nextDesign = switchLayoutPresetDesign(baseDesign, nextLayout, designLibrary);
    setBaseDesign(nextDesign);
    const nextHeader = nextDesign.headerPresetId
      ? designLibrary.headerPresets.find((p) => p.id === nextDesign.headerPresetId)
      : undefined;
    if (nextHeader) setHeaderDraft(presetToDraft(nextHeader));
    const nextFooter = nextDesign.footerPresetId
      ? designLibrary.footerPresets.find((p) => p.id === nextDesign.footerPresetId)
      : undefined;
    if (nextFooter) setFooterDraft(presetToDraft(nextFooter));
  };

  const handleEditSectionPreset = (type: 'header' | 'footer', presetId?: string) => {
    clearMessages();
    const list = type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const found = presetId ? list.find((p) => p.id === presetId) : list[0];
    if (found) {
      if (type === 'header') {
        setHeaderDraft(presetToDraft(found));
        setBaseDesign((prev) => applyHeaderPresetToDesign(prev, found, designLibrary.assets));
      } else {
        setFooterDraft(presetToDraft(found));
        if (activeLayout !== 'id-dinas') {
          setBaseDesign((prev) => applyFooterPresetToDesign(prev, found, designLibrary.assets));
        }
      }
    } else {
      const empty = createEmptyDraft(type, activeLayout);
      if (type === 'header') setHeaderDraft(empty);
      else setFooterDraft(empty);
    }
    setStudioMode('library');
    setLibraryTab(type === 'header' ? 'headers' : 'footers');
  };

  const handleCreateSectionPreset = (type: 'header' | 'footer') => {
    clearMessages();
    const empty = createEmptyDraft(type, activeLayout);
    if (type === 'header') setHeaderDraft(empty);
    else setFooterDraft(empty);
    setStudioMode('library');
    setLibraryTab(type === 'header' ? 'headers' : 'footers');
  };

  const handleSyncDraftFromPresetId = (type: 'header' | 'footer', presetId: string) => {
    const list = type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const found = list.find((p) => p.id === presetId);
    if (!found) return;
    if (type === 'header') setHeaderDraft(presetToDraft(found));
    else setFooterDraft(presetToDraft(found));
  };

  const canManagePreset = (preset: DesignSectionPreset) => (preset.groupCode ?? null) === groupCode;
  const canSaveDraft = (draft: PresetDraft) => {
    if (!draft.id) return true;
    const presets =
      draft.type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const existing = presets.find((preset) => preset.id === draft.id);
    return Boolean(existing && canManagePreset(existing));
  };

  const saveDraftPresetInternal = async (draft: PresetDraft): Promise<DesignSectionPreset> => {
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
    return saved;
  };

  const handleSaveSectionPreset = async (draft: PresetDraft) => {
    clearMessages();
    if (!draft.name.trim()) {
      setError('프리셋 이름을 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      await saveDraftPresetInternal(draft);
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
        setHeaderDraft(
          remaining[0] ? presetToDraft(remaining[0]) : createEmptyDraft('header', activeLayout)
        );
        if (baseDesign.headerPresetId === preset.id) {
          setBaseDesign((prev) => applyHeaderPresetToDesign(prev, null, designLibrary.assets));
        }
      } else {
        const remaining = designLibrary.footerPresets.filter((p) => p.id !== preset.id);
        setFooterDraft(
          remaining[0] ? presetToDraft(remaining[0]) : createEmptyDraft('footer', activeLayout)
        );
        if (baseDesign.footerPresetId === preset.id) {
          setBaseDesign((prev) => applyFooterPresetToDesign(prev, null, designLibrary.assets));
        }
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
    if (draft.type === 'header') setHeaderDraft(copy);
    else setFooterDraft(copy);
  };

  const handleAssetFileSelected = async (
    file: File | undefined,
    category: DesignAssetCategory,
    customName: string,
    bindTarget?: { section: 'header' | 'footer'; slot: 'logo' | 'bg' }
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

      if (bindTarget) {
        const setter = bindTarget.section === 'header' ? setHeaderDraft : setFooterDraft;
        setter((prev) =>
          bindTarget.slot === 'logo'
            ? { ...prev, logoAssetId: uploaded.id }
            : { ...prev, bgAssetId: uploaded.id }
        );
      } else if (category === 'background') {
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
      if (headerDraft.logoAssetId === asset.id) setHeaderDraft((p) => ({ ...p, logoAssetId: '' }));
      if (headerDraft.bgAssetId === asset.id) setHeaderDraft((p) => ({ ...p, bgAssetId: '' }));
      if (footerDraft.logoAssetId === asset.id) setFooterDraft((p) => ({ ...p, logoAssetId: '' }));
      if (footerDraft.bgAssetId === asset.id) setFooterDraft((p) => ({ ...p, bgAssetId: '' }));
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

  // Unified save: automatically saves any dirty active section preset first, then persists default design.
  const handleUnifiedSaveClick = async () => {
    clearMessages();
    setBusy(true);
    try {
      let designToSave = livePreviewDesign;
      if (headerDraftDirty && headerDraft.name.trim() && canSaveDraft(headerDraft)) {
        const savedHeader = await saveDraftPresetInternal(headerDraft);
        if (designToSave.headerPresetId === headerDraft.id || !headerDraft.id) {
          designToSave = applyHeaderPresetToDesign(designToSave, savedHeader, designLibrary.assets);
        }
      }
      if (footerDraftDirty && footerDraft.name.trim() && canSaveDraft(footerDraft)) {
        const savedFooter = await saveDraftPresetInternal(footerDraft);
        if (
          activeLayout !== 'id-dinas' &&
          (designToSave.footerPresetId === footerDraft.id || !footerDraft.id)
        ) {
          designToSave = applyFooterPresetToDesign(designToSave, savedFooter, designLibrary.assets);
        }
      }
      await onSaveDefaultDesign(designToSave, groupCode);
      setBaseDesign(designToSave);
      setFeedback(t.design.defaultDesignSavedNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : '기본 디자인 저장 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsertAssetIntoSection = (target: 'header' | 'footer', asset: DesignAsset) => {
    pendingInsertRef.current = { target, asset };
    setStudioMode('library');
    setLibraryTab(target === 'header' ? 'headers' : 'footers');
  };

  const renderSectionPresetEditor = (type: 'header' | 'footer') => {
    const presets = type === 'header' ? designLibrary.headerPresets : designLibrary.footerPresets;
    const draft = type === 'header' ? headerDraft : footerDraft;
    const setDraft = type === 'header' ? setHeaderDraft : setFooterDraft;
    const editorRef = type === 'header' ? headerEditorRef : footerEditorRef;
    const newLabel = type === 'header' ? t.design.newHeaderBtn : t.design.newFooterBtn;
    const isDirty = type === 'header' ? headerDraftDirty : footerDraftDirty;

    const standardGuidance =
      activeLayout === 'kr-official'
        ? type === 'header'
          ? '한국 표준 시행문 — 헤더에는 기관명·로고만 배치하고, 회사 정보(주소·연락처)는 푸터에서 관리하세요.'
          : '한국 표준 시행문 — 회사 정보(주소·전화·이메일·웹사이트)는 이 푸터 영역에 작성하며, 시행번호 아래에 출력됩니다.'
        : activeLayout === 'id-dinas'
          ? type === 'header'
            ? '인도네시아 표준 (Surat Dinas) — 로고·기관명·주소·연락처 등 회사 정보 전체를 헤더(Kop Surat)에 작성하세요.'
            : '인도네시아 표준 (Surat Dinas)에서는 푸터 회사 정보가 출력되지 않습니다. (KCN/한국 표준용 푸터는 편집 가능합니다.)'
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
              onClick={() => {
                clearMessages();
                setDraft(createEmptyDraft(type, activeLayout));
              }}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-xs font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{newLabel}</span>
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
                      className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface)] cursor-pointer"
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
                        className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] hover:bg-[var(--kcn-surface)] cursor-pointer disabled:opacity-45"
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
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[var(--kcn-text-muted)]">
              {t.design.presetNameLabel}
            </label>
            {isDirty && <Badge variant="warn">미저장</Badge>}
          </div>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder={t.design.presetNamePlaceholder}
            className="w-full rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
          />

          {/* Logo & Position (with inline upload) */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                  {t.design.sectionLogoLabel}
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={draft.logoAssetId}
                    onChange={(e) => setDraft({ ...draft, logoAssetId: e.target.value })}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  >
                    <option value="">{t.design.noLogoOption}</option>
                    {inlineAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    title="새 로고 바로 업로드"
                    onClick={() => {
                      inlineUploadTargetRef.current = { section: type, slot: 'logo' };
                      inlineLogoUploadRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-xs font-medium text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] cursor-pointer shrink-0 disabled:opacity-45"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">업로드</span>
                  </button>
                </div>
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

          {/* Section Background Image (with inline upload, opacity, fit, full-bleed) */}
          <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-[var(--kcn-text-muted)] mb-1.5">
                  {type === 'header' ? '헤더 배경 이미지' : '푸터 배경 이미지'}
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={type === 'header' ? '헤더 배경 이미지' : '푸터 배경 이미지'}
                    value={draft.bgAssetId}
                    onChange={(e) => setDraft({ ...draft, bgAssetId: e.target.value })}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  >
                    <option value="">{t.design.noBackgroundOption}</option>
                    {designLibrary.assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.category === 'background' ? '배경' : a.category})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    title="새 배경 이미지 바로 업로드"
                    onClick={() => {
                      inlineUploadTargetRef.current = { section: type, slot: 'bg' };
                      inlineBgUploadRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] text-xs font-medium text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] cursor-pointer shrink-0 disabled:opacity-45"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">업로드</span>
                  </button>
                </div>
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

          {/* Rich Text Editor (with font-size & line-height) */}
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

            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busy || !canSaveDraft(draft)}
              onClick={() => handleSaveSectionPreset(draft)}
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {t.design.savePresetBtn}
            </Button>
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Hidden inline upload inputs shared by Header & Footer editors */}
      <input
        ref={inlineLogoUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          const target = inlineUploadTargetRef.current ?? undefined;
          inlineUploadTargetRef.current = null;
          handleAssetFileSelected(file, 'logo', '', target);
        }}
      />
      <input
        ref={inlineBgUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          const target = inlineUploadTargetRef.current ?? undefined;
          inlineUploadTargetRef.current = null;
          handleAssetFileSelected(file, 'background', '', target);
        }}
      />

      {/* Row 1: Clean Page Header (Title never truncates + unified save) */}
      <PageHeader
        title={t.design.title}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.design.groupScopeLabel}
              value={groupCode ?? '__shared__'}
              onChange={(event) =>
                onChangeGroupCode(event.target.value === '__shared__' ? null : event.target.value)
              }
              className="max-w-[200px] rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2.5 py-2 text-sm text-[var(--kcn-text)]"
            >
              {isSuperAdmin && <option value="__shared__">{t.design.sharedLibraryOption}</option>}
              {groups.map((group) => (
                <option key={group.code} value={group.code}>
                  {group.name} ({group.code})
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant={hasUnsavedDesignChanges ? 'primary' : 'secondary'}
              size="md"
              disabled={busy}
              onClick={handleUnifiedSaveClick}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{t.design.saveDefaultDesignBtn}</span>
              {hasUnsavedDesignChanges && (
                <span
                  aria-label="변경사항 있음"
                  className="ml-0.5 inline-block h-2 w-2 rounded-full bg-current opacity-90"
                />
              )}
            </Button>

            <Button
              type="button"
              variant={hasUnsavedDesignChanges ? 'secondary' : 'primary'}
              size="md"
              onClick={() => onComposeWithDesign(livePreviewDesign, groupCode)}
            >
              <PenLine className="w-4 h-4" aria-hidden="true" />
              {t.design.useInComposerBtn}
            </Button>
          </div>
        }
      />

      {/* Row 2: 2-Mode Switcher + Contextual Library Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2">
        <div
          role="tablist"
          aria-label="공문 디자인 작업 모드"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={studioMode === 'assembly'}
            onClick={() => {
              clearMessages();
              setStudioMode('assembly');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              studioMode === 'assembly'
                ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>공문 서식 조립</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioMode === 'library'}
            onClick={() => {
              clearMessages();
              setStudioMode('library');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              studioMode === 'library'
                ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>헤더 · 푸터 · 이미지 보관함</span>
          </button>
        </div>

        {studioMode === 'library' ? (
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="보관함 탭">
            {(
              [
                { id: 'headers', label: t.design.tabHeaders, icon: LayoutPanelTop },
                { id: 'footers', label: t.design.tabFooters, icon: PanelBottom },
                { id: 'assets', label: t.design.tabAssets, icon: Stamp },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={libraryTab === id}
                onClick={() => {
                  clearMessages();
                  setLibraryTab(id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  libraryTab === id
                    ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                    : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-bg)] hover:text-[var(--kcn-text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-[var(--kcn-text-muted)]">
            {hasUnsavedDesignChanges ? (
              <Badge variant="warn">저장되지 않은 변경사항 있음</Badge>
            ) : (
              <span>표준별 헤더·푸터·직인·배경을 한 곳에서 조합하세요.</span>
            )}
          </div>
        )}
      </div>

      {groupCode && (
        <p className="text-xs text-[var(--kcn-text-muted)]">{t.design.sharedReadOnlyNotice}</p>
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

      {/* Main Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Active Mode Controls */}
        <div className="xl:col-span-6 space-y-4">
          {studioMode === 'assembly' ? (
            <DesignAssemblyPanel
              t={t}
              designLibrary={designLibrary}
              activeLayout={activeLayout}
              baseDesign={baseDesign}
              setBaseDesign={setBaseDesign}
              onSwitchLayout={handleSwitchLayoutPreset}
              inlineAssets={inlineAssets}
              backgroundAssets={backgroundAssets}
              groupCode={groupCode}
              busy={busy}
              bgUploadName={bgUploadName}
              setBgUploadName={setBgUploadName}
              onUploadAssetFile={handleAssetFileSelected}
              onRemoveAsset={handleRemoveAsset}
              onEditSectionPreset={handleEditSectionPreset}
              onCreateSectionPreset={handleCreateSectionPreset}
              onSyncDraftFromPresetId={handleSyncDraftFromPresetId}
            />
          ) : (
            <>
              {libraryTab === 'headers' && renderSectionPresetEditor('header')}
              {libraryTab === 'footers' && renderSectionPresetEditor('footer')}
              {libraryTab === 'assets' && (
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
                        value={assetCategory}
                        onChange={(e) => setAssetCategory(e.target.value as DesignAssetCategory)}
                        className="sm:w-32 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                      >
                        <option value="logo">{t.design.catLogo}</option>
                        <option value="seal">{t.design.catSeal}</option>
                        <option value="stamp">{t.design.catStamp}</option>
                        <option value="background">배경 이미지</option>
                      </select>

                      <input
                        ref={assetFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          handleAssetFileSelected(file, assetCategory, assetName);
                        }}
                      />
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        disabled={busy}
                        onClick={() => assetFileInputRef.current?.click()}
                      >
                        <Upload className="w-4 h-4" aria-hidden="true" />
                        <span>업로드</span>
                      </Button>
                    </div>
                  </section>

                  {/* Asset Library Grid */}
                  <section className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1">
                        {(
                          [
                            { id: 'all', label: t.design.catAll },
                            { id: 'logo', label: t.design.catLogo },
                            { id: 'seal', label: t.design.catSeal },
                            { id: 'stamp', label: t.design.catStamp },
                            { id: 'background', label: '배경' },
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
                        {filteredAssets.length}
                      </span>
                    </div>

                    {filteredAssets.length === 0 ? (
                      <p className="text-xs text-[var(--kcn-text-muted)] py-6 text-center">
                        {t.common.empty}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {filteredAssets.map((asset) => {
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
                                  {asset.category !== 'background' && (
                                    <>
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
                                        className={`inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md border transition-colors cursor-pointer ${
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
                                        className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
                                      >
                                        <LayoutPanelTop className="w-3.5 h-3.5" />
                                      </button>

                                      <button
                                        type="button"
                                        title={t.design.insertToFooterBtn}
                                        aria-label={t.design.insertToFooterBtn}
                                        onClick={() => handleInsertAssetIntoSection('footer', asset)}
                                        className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
                                      >
                                        <PanelBottom className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}

                                  <button
                                    type="button"
                                    disabled={busy || (asset.groupCode ?? null) !== groupCode}
                                    title={t.common.delete}
                                    aria-label={t.common.delete}
                                    onClick={() => handleRemoveAsset(asset)}
                                    className="ml-auto inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer disabled:opacity-45"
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
            </>
          )}
        </div>

        {/* Right Column: Sticky Live A4 Preview with Quick Standard Bar & Jump Pills */}
        <div className="xl:col-span-6 xl:sticky xl:top-20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-0.5">
              {(
                [
                  { id: 'kcn-standard', label: 'KCN 공용' },
                  { id: 'kr-official', label: '한국 표준' },
                  { id: 'id-dinas', label: '인도네시아' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSwitchLayoutPreset(item.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    activeLayout === item.id
                      ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                      : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  handleEditSectionPreset(
                    'header',
                    baseDesign.headerPresetId && baseDesign.headerPresetId !== NO_SECTION_PRESET_ID
                      ? baseDesign.headerPresetId
                      : undefined
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2 py-1 text-[11px] font-medium text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                <span>헤더 편집</span>
              </button>
              {!isFooterDisabledForLayout && (
                <button
                  type="button"
                  onClick={() =>
                    handleEditSectionPreset(
                      'footer',
                      baseDesign.footerPresetId &&
                        baseDesign.footerPresetId !== NO_SECTION_PRESET_ID
                        ? baseDesign.footerPresetId
                        : undefined
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2 py-1 text-[11px] font-medium text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>푸터 편집</span>
                </button>
              )}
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
