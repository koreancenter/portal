import type {
  DesignAsset,
  DesignAssetCategory,
  DesignBackgroundFit,
  DesignLibrary,
  DesignSectionPreset,
  DocumentDesign,
  DocumentLayoutPreset,
  LayoutPresetSectionBinding,
} from '../types';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export const MAX_DESIGN_ASSET_DATA_URL_LENGTH = 2_200_000;
export const NO_SECTION_PRESET_ID = '__none__';

export function isSafeDesignImageUrl(url: string | undefined | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) return false;
  if (SAFE_RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (/^\/assets\/[A-Za-z0-9._/-]+\.(png|jpe?g|webp|gif)$/i.test(trimmed) && !trimmed.includes('..')) {
    return true;
  }
  return false;
}

export function normalizeAssetCategory(value: unknown): DesignAssetCategory {
  if (value === 'logo' || value === 'seal' || value === 'stamp' || value === 'background') {
    return value;
  }
  return 'logo';
}

export function normalizeBackgroundFit(value: unknown): DesignBackgroundFit {
  if (value === 'cover' || value === 'contain' || value === 'center') {
    return value;
  }
  return 'cover';
}

export function normalizeLayoutPreset(value: unknown): DocumentLayoutPreset {
  if (value === 'kr-official' || value === 'id-dinas') {
    return value;
  }
  return 'kcn-standard';
}

export function resolveAssetUrl(assetId: string | undefined, fallbackUrl: string | undefined, assets: DesignAsset[]): string | undefined {
  if (assetId) {
    const found = assets.find((a) => a.id === assetId);
    if (found && isSafeDesignImageUrl(found.dataUrl)) {
      return found.dataUrl;
    }
  }
  if (isSafeDesignImageUrl(fallbackUrl)) {
    return fallbackUrl;
  }
  return undefined;
}

/**
 * Validates and clamps a client-supplied DocumentDesign object so untrusted URLs,
 * oversized HTML blobs, and out-of-range numeric values cannot be persisted.
 */
export function sanitizeDocumentDesign(
  raw: Partial<DocumentDesign> | undefined | null,
  fallback: DocumentDesign
): DocumentDesign {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Partial<DocumentDesign>;
  const headerLogoPos =
    b.headerLogoPosition === 'center' || b.headerLogoPosition === 'right'
      ? b.headerLogoPosition
      : 'left';
  const footerLogoPos =
    b.footerLogoPosition === 'center' || b.footerLogoPosition === 'right'
      ? b.footerLogoPosition
      : 'left';
  const approvalBoxLabels = Array.isArray(b.approvalBoxLabels)
    ? b.approvalBoxLabels
        .slice(0, 8)
        .map((label, index) => String(label).trim().slice(0, 24) || `${index + 1}`)
    : fallback.approvalBoxLabels;

function sanitizePresetBindings(
  raw: unknown
): Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const source = raw as Record<string, unknown>;
  const result: Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>> = {};
  const keys: DocumentLayoutPreset[] = ['kcn-standard', 'kr-official', 'id-dinas'];
  let hasAny = false;
  for (const key of keys) {
    const entry = source[key];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const headerPresetId =
      typeof obj.headerPresetId === 'string' && obj.headerPresetId.trim()
        ? obj.headerPresetId.trim().slice(0, 80)
        : undefined;
    const footerPresetId =
      key === 'id-dinas'
        ? undefined
        : typeof obj.footerPresetId === 'string' && obj.footerPresetId.trim()
          ? obj.footerPresetId.trim().slice(0, 80)
          : undefined;
    if (headerPresetId || footerPresetId) {
      result[key] = { headerPresetId, footerPresetId };
      hasAny = true;
    }
  }
  return hasAny ? result : undefined;
}

  return {
    ...fallback,
    layoutPreset: normalizeLayoutPreset(b.layoutPreset ?? fallback.layoutPreset),
    presetBindings: sanitizePresetBindings(b.presetBindings ?? fallback.presetBindings),
    headerStyle:
      b.headerStyle === 'diplomatic' || b.headerStyle === 'minimal'
        ? b.headerStyle
        : b.headerStyle === 'standard'
        ? 'standard'
        : fallback.headerStyle,
    fontStyle:
      b.fontStyle === 'serif' || b.fontStyle === 'sans' || b.fontStyle === 'times'
        ? b.fontStyle
        : fallback.fontStyle,
    organizationTitle: String(b.organizationTitle ?? fallback.organizationTitle)
      .trim()
      .slice(0, 120),
    organizationSubtitle: String(b.organizationSubtitle ?? fallback.organizationSubtitle)
      .trim()
      .slice(0, 160),
    addressLine: String(b.addressLine ?? fallback.addressLine).trim().slice(0, 200),
    contactLine: String(b.contactLine ?? fallback.contactLine).trim().slice(0, 200),
    showSeal: b.showSeal !== undefined ? Boolean(b.showSeal) : fallback.showSeal,
    showApprovalBox:
      b.showApprovalBox !== undefined ? b.showApprovalBox !== false : fallback.showApprovalBox !== false,
    approvalBoxLabels: approvalBoxLabels?.slice(0, 8) ?? fallback.approvalBoxLabels,
    sealLabel: String(b.sealLabel ?? fallback.sealLabel).trim().slice(0, 60),
    watermarkText: String(b.watermarkText ?? fallback.watermarkText ?? '').trim().slice(0, 80),
    density:
      b.density === 'compact'
        ? 'compact'
        : b.density === 'standard'
        ? 'standard'
        : fallback.density,
    headerPresetId:
      typeof b.headerPresetId === 'string' && b.headerPresetId.trim()
        ? b.headerPresetId.trim().slice(0, 80)
        : undefined,
    customHeaderHtml:
      typeof b.customHeaderHtml === 'string' && b.customHeaderHtml.trim()
        ? b.customHeaderHtml.slice(0, 250_000)
        : undefined,
    headerLogoUrl: isSafeDesignImageUrl(b.headerLogoUrl) ? b.headerLogoUrl : undefined,
    headerLogoPosition: headerLogoPos,
    headerLogoHeightPx:
      typeof b.headerLogoHeightPx === 'number' && Number.isFinite(b.headerLogoHeightPx)
        ? Math.min(140, Math.max(20, Math.round(b.headerLogoHeightPx)))
        : 48,
    headerBgAssetId:
      typeof b.headerBgAssetId === 'string' && b.headerBgAssetId.trim()
        ? b.headerBgAssetId.trim().slice(0, 80)
        : undefined,
    headerBgImageUrl: isSafeDesignImageUrl(b.headerBgImageUrl) ? b.headerBgImageUrl : undefined,
    headerBgOpacity:
      typeof b.headerBgOpacity === 'number' && Number.isFinite(b.headerBgOpacity)
        ? Math.min(1, Math.max(0.05, b.headerBgOpacity))
        : 1,
    headerBgFit: normalizeBackgroundFit(b.headerBgFit),
    headerBgFullBleed: b.headerBgFullBleed !== false,
    headerShowDivider: b.headerShowDivider !== false,
    footerPresetId:
      typeof b.footerPresetId === 'string' && b.footerPresetId.trim()
        ? b.footerPresetId.trim().slice(0, 80)
        : undefined,
    customFooterHtml:
      typeof b.customFooterHtml === 'string' && b.customFooterHtml.trim()
        ? b.customFooterHtml.slice(0, 250_000)
        : undefined,
    footerLogoUrl: isSafeDesignImageUrl(b.footerLogoUrl) ? b.footerLogoUrl : undefined,
    footerLogoPosition: footerLogoPos,
    footerLogoHeightPx:
      typeof b.footerLogoHeightPx === 'number' && Number.isFinite(b.footerLogoHeightPx)
        ? Math.min(140, Math.max(20, Math.round(b.footerLogoHeightPx)))
        : 32,
    footerBgAssetId:
      typeof b.footerBgAssetId === 'string' && b.footerBgAssetId.trim()
        ? b.footerBgAssetId.trim().slice(0, 80)
        : undefined,
    footerBgImageUrl: isSafeDesignImageUrl(b.footerBgImageUrl) ? b.footerBgImageUrl : undefined,
    footerBgOpacity:
      typeof b.footerBgOpacity === 'number' && Number.isFinite(b.footerBgOpacity)
        ? Math.min(1, Math.max(0.05, b.footerBgOpacity))
        : 1,
    footerBgFit: normalizeBackgroundFit(b.footerBgFit),
    footerBgFullBleed: b.footerBgFullBleed !== false,
    footerShowDivider: b.footerShowDivider !== false,
    sealAssetId:
      typeof b.sealAssetId === 'string' && b.sealAssetId.trim()
        ? b.sealAssetId.trim().slice(0, 80)
        : undefined,
    sealImageUrl: isSafeDesignImageUrl(b.sealImageUrl) ? b.sealImageUrl : undefined,
    representativeName:
      typeof b.representativeName === 'string' && b.representativeName.trim()
        ? b.representativeName.trim().slice(0, 80)
        : undefined,
    representativeTitle:
      typeof b.representativeTitle === 'string' && b.representativeTitle.trim()
        ? b.representativeTitle.trim().slice(0, 120)
        : undefined,
    representativeSignatureAssetId:
      typeof b.representativeSignatureAssetId === 'string' && b.representativeSignatureAssetId.trim()
        ? b.representativeSignatureAssetId.trim().slice(0, 80)
        : undefined,
    representativeSignatureUrl: isSafeDesignImageUrl(b.representativeSignatureUrl)
      ? b.representativeSignatureUrl
      : undefined,
    issueCity:
      typeof b.issueCity === 'string' && b.issueCity.trim()
        ? b.issueCity.trim().slice(0, 80)
        : undefined,
    backgroundAssetId:
      typeof b.backgroundAssetId === 'string' && b.backgroundAssetId.trim()
        ? b.backgroundAssetId.trim().slice(0, 80)
        : undefined,
    backgroundImageUrl: isSafeDesignImageUrl(b.backgroundImageUrl) ? b.backgroundImageUrl : undefined,
    backgroundOpacity:
      typeof b.backgroundOpacity === 'number' && Number.isFinite(b.backgroundOpacity)
        ? Math.min(1, Math.max(0.05, b.backgroundOpacity))
        : 0.15,
    backgroundFit: normalizeBackgroundFit(b.backgroundFit),
  };
}

export function applyHeaderPresetToDesign(
  design: DocumentDesign,
  preset: DesignSectionPreset | null,
  assets: DesignAsset[]
): DocumentDesign {
  const activeLayout = normalizeLayoutPreset(design.layoutPreset);
  const prevBinding = design.presetBindings?.[activeLayout] ?? {};
  const resolvedId = preset ? preset.id : NO_SECTION_PRESET_ID;
  const nextBindings: Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>> = {
    ...(design.presetBindings ?? {}),
    [activeLayout]: {
      ...prevBinding,
      headerPresetId: resolvedId,
    },
  };
  if (!preset) {
    return {
      ...design,
      presetBindings: nextBindings,
      headerPresetId: NO_SECTION_PRESET_ID,
      customHeaderHtml: undefined,
      headerLogoUrl: undefined,
      headerLogoPosition: undefined,
      headerLogoHeightPx: undefined,
      headerBgAssetId: undefined,
      headerBgImageUrl: undefined,
      headerBgOpacity: undefined,
      headerBgFit: undefined,
      headerBgFullBleed: undefined,
      headerShowDivider: undefined,
    };
  }
  const logoUrl = resolveAssetUrl(preset.logoAssetId, preset.logoUrl, assets);
  const bgUrl = resolveAssetUrl(preset.bgAssetId, preset.bgImageUrl, assets);
  return {
    ...design,
    presetBindings: nextBindings,
    headerPresetId: preset.id,
    customHeaderHtml: preset.html,
    headerLogoUrl: logoUrl,
    headerLogoPosition: preset.logoPosition ?? 'left',
    headerLogoHeightPx: preset.logoHeightPx ?? 48,
    headerBgAssetId: preset.bgAssetId,
    headerBgImageUrl: bgUrl,
    headerBgOpacity: preset.bgOpacity ?? 1,
    headerBgFit: preset.bgFit ?? 'cover',
    headerBgFullBleed: preset.bgFullBleed !== false,
    headerShowDivider: preset.showDivider !== false,
  };
}

export function applyFooterPresetToDesign(
  design: DocumentDesign,
  preset: DesignSectionPreset | null,
  assets: DesignAsset[]
): DocumentDesign {
  const activeLayout = normalizeLayoutPreset(design.layoutPreset);
  const prevBinding = design.presetBindings?.[activeLayout] ?? {};
  const resolvedId = !preset || activeLayout === 'id-dinas' ? NO_SECTION_PRESET_ID : preset.id;
  const nextBindings: Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>> = {
    ...(design.presetBindings ?? {}),
    [activeLayout]: {
      ...prevBinding,
      footerPresetId: activeLayout === 'id-dinas' ? undefined : resolvedId,
    },
  };
  if (!preset || activeLayout === 'id-dinas') {
    return {
      ...design,
      presetBindings: nextBindings,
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
    };
  }
  const logoUrl = resolveAssetUrl(preset.logoAssetId, preset.logoUrl, assets);
  const bgUrl = resolveAssetUrl(preset.bgAssetId, preset.bgImageUrl, assets);
  return {
    ...design,
    presetBindings: nextBindings,
    footerPresetId: preset.id,
    customFooterHtml: preset.html,
    footerLogoUrl: logoUrl,
    footerLogoPosition: preset.logoPosition ?? 'left',
    footerLogoHeightPx: preset.logoHeightPx ?? 32,
    footerBgAssetId: preset.bgAssetId,
    footerBgImageUrl: bgUrl,
    footerBgOpacity: preset.bgOpacity ?? 1,
    footerBgFit: preset.bgFit ?? 'cover',
    footerBgFullBleed: preset.bgFullBleed !== false,
    footerShowDivider: preset.showDivider !== false,
  };
}

/**
 * Switches between layout standards (kcn-standard, kr-official, id-dinas) while
 * isolating each standard's bound header and footer presets so company info
 * entered for one standard never leaks into another standard.
 */
export function switchLayoutPresetDesign(
  design: DocumentDesign,
  nextLayout: DocumentLayoutPreset,
  library: Pick<DesignLibrary, 'headerPresets' | 'footerPresets' | 'assets'>
): DocumentDesign {
  const prevLayout = normalizeLayoutPreset(design.layoutPreset);
  const normalizedNext = normalizeLayoutPreset(nextLayout);
  if (prevLayout === normalizedNext) return design;

  const updatedBindings: Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>> = {
    ...(design.presetBindings ?? {}),
    [prevLayout]: {
      headerPresetId: design.headerPresetId,
      footerPresetId: prevLayout === 'id-dinas' ? undefined : design.footerPresetId,
    },
  };

  const targetBinding = updatedBindings[normalizedNext] ?? {};
  const nextHeader = targetBinding.headerPresetId
    ? library.headerPresets.find((p) => p.id === targetBinding.headerPresetId) ?? null
    : null;
  const nextFooter =
    normalizedNext === 'id-dinas'
      ? null
      : targetBinding.footerPresetId
        ? library.footerPresets.find((p) => p.id === targetBinding.footerPresetId) ?? null
        : null;

  let next: DocumentDesign = {
    ...design,
    layoutPreset: normalizedNext,
    presetBindings: updatedBindings,
  };
  next = applyHeaderPresetToDesign(next, nextHeader, library.assets);
  next = applyFooterPresetToDesign(next, nextFooter, library.assets);
  return next;
}

export function applySealAssetToDesign(
  design: DocumentDesign,
  asset: DesignAsset | null
): DocumentDesign {
  if (!asset || !isSafeDesignImageUrl(asset.dataUrl)) {
    return {
      ...design,
      sealAssetId: undefined,
      sealImageUrl: undefined,
    };
  }
  return {
    ...design,
    showSeal: true,
    sealAssetId: asset.id,
    sealImageUrl: asset.dataUrl,
  };
}

export function applySignatureAssetToDesign(
  design: DocumentDesign,
  asset: DesignAsset | null
): DocumentDesign {
  if (!asset || !isSafeDesignImageUrl(asset.dataUrl)) {
    return {
      ...design,
      representativeSignatureAssetId: undefined,
      representativeSignatureUrl: undefined,
    };
  }
  return {
    ...design,
    representativeSignatureAssetId: asset.id,
    representativeSignatureUrl: asset.dataUrl,
  };
}

export function applyBackgroundAssetToDesign(
  design: DocumentDesign,
  asset: DesignAsset | null
): DocumentDesign {
  if (!asset || !isSafeDesignImageUrl(asset.dataUrl)) {
    return {
      ...design,
      backgroundAssetId: undefined,
      backgroundImageUrl: undefined,
    };
  }
  return {
    ...design,
    backgroundAssetId: asset.id,
    backgroundImageUrl: asset.dataUrl,
    backgroundOpacity: typeof design.backgroundOpacity === 'number' ? design.backgroundOpacity : 0.15,
    backgroundFit: design.backgroundFit || 'cover',
  };
}

/**
 * Validates and compresses an uploaded raster image File into a safe data URL.
 * Preserves PNG transparency for logos/seals/stamps while capping dimensions cleanly.
 */
export async function readAndOptimizeImageFile(
  file: File,
  category: DesignAssetCategory
): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    throw new Error('PNG, JPG, WebP, GIF 이미지 파일만 업로드할 수 있습니다.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('원본 이미지는 8MB 이하만 업로드할 수 있습니다.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('이미지 파일을 읽는 중 오류가 발생했습니다.'));
    reader.readAsDataURL(file);
  });

  if (mime === 'image/gif') {
    if (rawDataUrl.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) {
      throw new Error('GIF 이미지 용량이 제한(1.5MB)을 초과했습니다.');
    }
    return { dataUrl: rawDataUrl, mimeType: 'image/gif', width: 0, height: 0 };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
    el.src = rawDataUrl;
  });

  const maxDim = category === 'background' ? 1400 : 640;
  let targetW = img.naturalWidth || img.width || 256;
  let targetH = img.naturalHeight || img.height || 256;

  if (targetW > maxDim || targetH > maxDim) {
    const scale = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: rawDataUrl, mimeType: mime, width: targetW, height: targetH };
  }
  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Preserve transparency for PNG/WebP logos & seals; use JPEG/WebP for large backgrounds if needed
  const outputMime = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  let optimized =
    outputMime === 'image/jpeg'
      ? canvas.toDataURL('image/jpeg', 0.86)
      : canvas.toDataURL('image/png');

  if (optimized.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) {
    optimized = canvas.toDataURL('image/webp', 0.82);
  }
  if (optimized.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) {
    throw new Error('최적화 후에도 이미지 크기가 제한을 초과합니다. 더 작은 이미지를 사용해 주세요.');
  }

  const finalMime = optimized.startsWith('data:image/webp')
    ? 'image/webp'
    : optimized.startsWith('data:image/jpeg')
    ? 'image/jpeg'
    : 'image/png';

  return { dataUrl: optimized, mimeType: finalMime, width: targetW, height: targetH };
}
