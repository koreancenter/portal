import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  FileCheck2,
  FileText,
  Palette,
  Plus,
  Printer,
  RotateCcw,
  Save,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import { localDb } from '../lib/localDb';
import type {
  ApprovalStep,
  AuthUser,
  DesignLibrary,
  DocumentDesign,
  DocumentFontStyle,
  DocumentLayoutPreset,
  DocumentTemplate,
  DocumentTranslations,
  Locale,
  Member,
  MemberGroup,
  OfficialDocument,
  SecurityLevel,
} from '../types';
import {
  AUTOSAVE_INTERVAL_MS,
  computeDraftFingerprint,
  getAutosaveDraftKey,
  shouldPromptDraftRestore,
  type ComposerAutosaveDraft,
  type ComposerDraftSnapshot,
} from '../utils/autosave';
import { extractVerificationToken } from '../utils/approval';
import {
  A4_LOGICAL_HEIGHT_PX,
  computeA4PageMetrics,
  formatPageCountLabel,
  type A4PageMetrics,
} from '../utils/a4Pagination';
import {
  applyBackgroundAssetToDesign,
  applyFooterPresetToDesign,
  applyHeaderPresetToDesign,
  applySealAssetToDesign,
  NO_SECTION_PRESET_ID,
  normalizeLayoutPreset,
  switchLayoutPresetDesign,
} from '../utils/designAssets';
import { generateOfficialDocNumber, normalizeTags } from '../utils/docNumber';
import { DOCUMENT_LANGUAGES, getDocumentLanguages } from '../utils/documentLanguages';
import {
  extractSpeechTranscripts,
  getSpeechRecognitionConstructor,
  localeToSpeechLang,
  mapSpeechErrorCode,
  type SpeechRecognitionInstance,
} from '../utils/speechDictation';
import { ComposerPaperCanvas } from './ComposerPaperCanvas';
import { ComposerSaveTemplateModal } from './ComposerSaveTemplateModal';
import { OfficialDocPaper } from './OfficialDocPaper';
import { ScaledA4Preview } from './ScaledA4Preview';
import { RecipientDirectoryModal } from './RecipientDirectoryModal';
import type { TiptapWordProcessorHandle } from './TiptapWordProcessor';
import { Badge, Button, PageHeader, Select } from './ui';
import { ZoomablePaperStage } from './ZoomablePaperStage';

const PRESET_DOCUMENT_TAGS = [
  'Urgent',
  'Meeting Minutes',
  'Confidential',
  'Notice',
  'Cooperation',
] as const;

interface ComposerViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  existingDocuments: OfficialDocument[];
  templates: DocumentTemplate[];
  sharedDesignLibrary: DesignLibrary;
  designLibraries: Record<string, DesignLibrary>;
  editingDocument: OfficialDocument | null;
  initialTemplate: DocumentTemplate | null;
  initialDesign?: DocumentDesign | null;
  initialBranchCode?: string | null;
  onSaveDocument: (doc: Partial<OfficialDocument>) => Promise<OfficialDocument | null>;
  onSaveTemplate: (tpl: Omit<DocumentTemplate, 'id' | 'createdAt'>) => Promise<void>;
  onCreateNewDocument: () => void;
  onOpenSavedDocument: (docId: string) => void;
}

function getDefaultDesign(library: DesignLibrary): DocumentDesign {
  let resolved: DocumentDesign = {
    ...DEFAULT_DOCUMENT_DESIGN,
    ...library.defaultDesign,
  };
  if (!resolved.customHeaderHtml && library.headerPresets.length > 0) {
    const defaultHeader =
      library.headerPresets.find((preset) => preset.id === resolved.headerPresetId) ||
      library.headerPresets.find((preset) => preset.isDefault) ||
      library.headerPresets[0];
    if (defaultHeader) {
      resolved = applyHeaderPresetToDesign(resolved, defaultHeader, library.assets);
    }
  }
  if (!resolved.customFooterHtml && library.footerPresets.length > 0) {
    const defaultFooter =
      library.footerPresets.find((preset) => preset.id === resolved.footerPresetId) ||
      library.footerPresets.find((preset) => preset.isDefault) ||
      library.footerPresets[0];
    if (defaultFooter) {
      resolved = applyFooterPresetToDesign(resolved, defaultFooter, library.assets);
    }
  }
  return resolved;
}

export const ComposerView: React.FC<ComposerViewProps> = ({
  t,
  currentUser,
  members,
  groups,
  existingDocuments,
  templates,
  sharedDesignLibrary,
  designLibraries,
  editingDocument,
  initialTemplate,
  initialDesign,
  initialBranchCode,
  onSaveDocument,
  onSaveTemplate,
  onCreateNewDocument,
  onOpenSavedDocument,
}) => {
  const initialBranch = editingDocument?.branchCode ||
    (initialBranchCode && groups.some((group) => group.code === initialBranchCode) ? initialBranchCode : '') ||
    (groups.some((group) => group.code === currentUser.branchCode) ? currentUser.branchCode : groups[0]?.code) || 'HQ';
  const defaultAutoNumber = useMemo(
    () =>
      editingDocument?.docNumber ||
      generateOfficialDocNumber({
        branchCode: initialBranch,
        year: new Date().getFullYear(),
        existingDocNumbers: existingDocuments.map((d) => d.docNumber),
      }),
    [editingDocument, initialBranch, existingDocuments]
  );

  const [docId, setDocId] = useState<string | undefined>(editingDocument?.id);
  const [branchCode, setBranchCode] = useState(initialBranch);
  const designLibrary = designLibraries[branchCode] ?? sharedDesignLibrary;
  const [approvableMembers, setApprovableMembers] = useState<{ id: string; fullName: string }[]>([]);
  const [approversLoading, setApproversLoading] = useState(true);
  const [approversError, setApproversError] = useState('');
  useEffect(() => {
    let active = true;
    setApproversLoading(true);
    setApproversError('');
    setApprovableMembers([]);
    apiClient.listGroupApprovers(branchCode).then(({ approvers }) => {
      if (!active) return;
      setApprovableMembers(approvers);
      setSelectedApproverIds((current) => current.filter((id) => approvers.some((approver) => approver.id === id)));
    }).catch((err) => {
      if (active) setApproversError(err instanceof Error ? err.message : t.composer.approversLoadError);
    }).finally(() => {
      if (active) setApproversLoading(false);
    });
    return () => { active = false; };
  }, [branchCode, t.composer.approversLoadError]);
  const [docNumber, setDocNumber] = useState(defaultAutoNumber);
  const [category, setCategory] = useState(editingDocument?.category || initialTemplate?.category || '협조요청');
  const [securityLevel, setSecurityLevel] = useState<SecurityLevel>(
    editingDocument?.securityLevel || initialTemplate?.securityLevel || 'internal'
  );
  const [defaultLang, setDefaultLang] = useState<Locale>(editingDocument?.defaultLang ?? 'ko');
  const [activeLang, setActiveLang] = useState<Locale>(editingDocument?.defaultLang ?? 'ko');
  const [translations, setTranslations] = useState<DocumentTranslations>(() =>
    editingDocument
      ? getDocumentLanguages(editingDocument).translations
      : { ko: {
          title: initialTemplate?.defaultTitle || '',
          bodyHtml: initialTemplate?.bodyHtml ||
            '<p>1. 귀 기관(지부)의 발전을 기원합니다.</p><p>2. 아래와 같이 공문 사항을 전달하오니 검토 후 회신 부탁드립니다.</p><p>끝.</p>',
        } }
  );
  const translationsRef = useRef(translations);
  translationsRef.current = translations;
  const title = translations[activeLang]?.title ?? '';
  const bodyHtml = translations[activeLang]?.bodyHtml ?? '';
  const setTitle = (value: string) => setTranslations((prev) => ({
    ...prev, [activeLang]: { title: value, bodyHtml: prev[activeLang]?.bodyHtml ?? '' },
  }));
  const setBodyHtml = (value: string) => setTranslations((prev) => ({
    ...prev, [activeLang]: { title: prev[activeLang]?.title ?? '', bodyHtml: value },
  }));
  const [senderOrg, setSenderOrg] = useState(
    editingDocument?.senderOrg || '한국센터글로벌네트워크 중앙본부'
  );
  const [senderName, setSenderName] = useState(
    editingDocument?.senderName || currentUser.fullName
  );
  const [recipientOrg, setRecipientOrg] = useState(
    editingDocument?.recipientOrg || 'KCN Indonesia · Jakarta Center'
  );
  const [recipientName, setRecipientName] = useState(
    editingDocument?.recipientName || 'Budi Santoso'
  );
  const [recipientEmail, setRecipientEmail] = useState(
    editingDocument?.recipientEmail || 'budi.santoso@koreancenter.net'
  );
  const [recipientMemberIds, setRecipientMemberIds] = useState<string[]>(
    editingDocument?.recipientMemberIds ?? []
  );
  const [ccLine, setCcLine] = useState(editingDocument?.ccLine || '');
  const [tags, setTags] = useState<string[]>(() =>
    normalizeTags(editingDocument?.tags ?? initialTemplate?.tags ?? [])
  );
  const [tagInput, setTagInput] = useState('');
  const [design, setDesign] = useState<DocumentDesign>(() => {
    if (editingDocument?.design) {
      return {
        ...DEFAULT_DOCUMENT_DESIGN,
        ...editingDocument.design,
        layoutPreset: normalizeLayoutPreset(
          editingDocument.layoutPreset ?? editingDocument.design.layoutPreset
        ),
      };
    }
    if (initialTemplate?.design) {
      return {
        ...DEFAULT_DOCUMENT_DESIGN,
        ...initialTemplate.design,
        layoutPreset: normalizeLayoutPreset(
          initialTemplate.layoutPreset ?? initialTemplate.design.layoutPreset
        ),
      };
    }
    if (initialDesign) {
      return { ...DEFAULT_DOCUMENT_DESIGN, ...initialDesign };
    }
    return getDefaultDesign(designLibrary);
  });
  const handleChangeBranchCode = (nextBranchCode: string) => {
    setBranchCode(nextBranchCode);
    if (!editingDocument && !initialTemplate && !initialDesign) {
      setDesign(
        getDefaultDesign(designLibraries[nextBranchCode] ?? sharedDesignLibrary)
      );
    }
  };

  const [selectedApproverIds, setSelectedApproverIds] = useState<string[]>(() => {
    if (editingDocument?.approvalSteps?.length) {
      return editingDocument.approvalSteps.map((s) => s.approverId);
    }
    return [];
  });

  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [pageZoom, setPageZoom] = useState<number>(100);
  const printAfterPreviewRef = useRef(false);
  const [directoryTarget, setDirectoryTarget] = useState<'recipient' | 'cc' | null>(null);
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);

  useEffect(() => {
    if (mode !== 'preview' || !printAfterPreviewRef.current) return;
    printAfterPreviewRef.current = false;
    window.requestAnimationFrame(() => window.print());
  }, [mode]);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recoverableDraft, setRecoverableDraft] = useState<ComposerAutosaveDraft | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');

  const editorRef = useRef<TiptapWordProcessorHandle>(null);
  const composerPaperRef = useRef<HTMLElement | null>(null);
  const previewPaperHostRef = useRef<HTMLDivElement | null>(null);
  const approvalSectionRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechLang = useMemo(() => localeToSpeechLang(activeLang), [activeLang]);
  const [pageMetrics, setPageMetrics] = useState<A4PageMetrics>(() =>
    computeA4PageMetrics(A4_LOGICAL_HEIGHT_PX, 0)
  );

  useEffect(() => {
    const targetEl =
      mode === 'write'
        ? composerPaperRef.current
        : (previewPaperHostRef.current?.querySelector('.kcn-printable-doc') as HTMLElement | null);
    if (!targetEl) return;

    const measure = () => {
      let nonPrintableHeight = 0;
      if (mode === 'write') {
        const chromeNodes = targetEl.querySelectorAll<HTMLElement>('[data-non-printable-chrome="true"]');
        chromeNodes.forEach((node) => {
          const style = window.getComputedStyle(node);
          const marginTop = Number.parseFloat(style.marginTop) || 0;
          const marginBottom = Number.parseFloat(style.marginBottom) || 0;
          nonPrintableHeight += node.offsetHeight + marginTop + marginBottom;
        });
      }
      const next = computeA4PageMetrics(targetEl.offsetHeight, nonPrintableHeight, A4_LOGICAL_HEIGHT_PX);
      setPageMetrics((prev) => {
        if (
          prev.estimatedPages === next.estimatedPages &&
          prev.printableHeightPx === next.printableHeightPx &&
          prev.pageBreakOffsetsPx.length === next.pageBreakOffsetsPx.length &&
          prev.pageBreakOffsetsPx.every((v, idx) => v === next.pageBreakOffsetsPx[idx])
        ) {
          return prev;
        }
        return next;
      });
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(targetEl);

    if (mode === 'write') {
      const chromeNodes = targetEl.querySelectorAll<HTMLElement>('[data-non-printable-chrome="true"]');
      chromeNodes.forEach((node) => observer.observe(node));
    }

    return () => {
      observer.disconnect();
    };
  }, [mode, activeLang, design.density, isDictating, voiceError]);

  const stopDictation = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.onstart = null;
      try {
        rec.stop();
      } catch {
        // Ignore already-stopped recognition errors
      }
      recognitionRef.current = null;
    }
    setIsDictating(false);
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    return () => {
      stopDictation();
    };
  }, [stopDictation]);

  useEffect(() => {
    if (mode !== 'write' && isDictating) {
      stopDictation();
    }
  }, [mode, isDictating, stopDictation]);

  const handleToggleDictation = () => {
    setVoiceError('');
    if (isDictating) {
      stopDictation();
      return;
    }

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      setVoiceError(t.composer.voiceUnsupported);
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = speechLang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsDictating(true);
        setVoiceError('');
      };

      recognition.onresult = (event) => {
        const { finalText, interimText } = extractSpeechTranscripts(
          event.results,
          event.resultIndex
        );
        setInterimTranscript(interimText);
        if (finalText) {
          editorRef.current?.insertText(finalText);
        }
      };

      recognition.onerror = (event) => {
        const category = mapSpeechErrorCode(event.error);
        if (category === 'not_allowed') {
          setVoiceError(t.composer.voicePermissionDenied);
        } else if (category === 'no_speech') {
          setVoiceError(t.composer.voiceNoSpeech);
        } else if (event.error !== 'aborted') {
          setVoiceError(t.composer.voiceErrorGeneric);
        }
        setIsDictating(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };

      recognition.onend = () => {
        setIsDictating(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceError(t.composer.voiceErrorGeneric);
      stopDictation();
    }
  };

  const draftKey = useMemo(() => getAutosaveDraftKey(docId), [docId]);

  const currentDraftSnapshot: ComposerDraftSnapshot = useMemo(
    () => ({
      docId,
      docNumber,
      branchCode,
      category,
      securityLevel,
      title: translations[defaultLang]?.title ?? '',
      senderOrg,
      senderName,
      recipientOrg,
      recipientName,
      recipientEmail,
      recipientMemberIds,
      ccLine,
      tags,
      bodyHtml: translations[defaultLang]?.bodyHtml ?? '',
      defaultLang,
      translations,
      design,
      selectedApproverIds,
    }),
    [
      docId,
      docNumber,
      branchCode,
      category,
      securityLevel,
      title,
      senderOrg,
      senderName,
      recipientOrg,
      recipientName,
      recipientEmail,
      recipientMemberIds,
      ccLine,
      tags,
      bodyHtml,
      defaultLang,
      translations,
      design,
      selectedApproverIds,
    ]
  );

  const latestDraftRef = useRef<ComposerDraftSnapshot>(currentDraftSnapshot);
  latestDraftRef.current = currentDraftSnapshot;

  const lastSavedFingerprintRef = useRef<string>(computeDraftFingerprint(currentDraftSnapshot));

  // Check IndexedDB on mount for a newer unsaved local draft
  useEffect(() => {
    let cancelled = false;
    const initialFp = computeDraftFingerprint(latestDraftRef.current);
    const key = getAutosaveDraftKey(editingDocument?.id);

    localDb.getAutosaveDraft(key).then((saved) => {
      if (cancelled) return;
      if (shouldPromptDraftRestore(saved, initialFp, editingDocument?.updatedAt)) {
        setRecoverableDraft(saved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [editingDocument?.id, editingDocument?.updatedAt]);

  // Periodically autosave current draft to Local IndexedDB every 30 seconds when modified
  useEffect(() => {
    const timer = window.setInterval(() => {
      const snapshot = latestDraftRef.current;
      const fp = computeDraftFingerprint(snapshot);
      if (fp === lastSavedFingerprintRef.current) {
        return;
      }
      const nowIso = new Date().toISOString();
      const key = getAutosaveDraftKey(snapshot.docId);
      const record: ComposerAutosaveDraft = {
        ...snapshot,
        id: key,
        savedAt: nowIso,
      };
      localDb.saveAutosaveDraft(record).then(() => {
        lastSavedFingerprintRef.current = fp;
        setRecoverableDraft(null);
      });
    }, AUTOSAVE_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const handleRestoreAutosavedDraft = () => {
    if (!recoverableDraft) return;
    setDocNumber(recoverableDraft.docNumber ?? '');
    setBranchCode(recoverableDraft.branchCode || 'HQ');
    setCategory(recoverableDraft.category ?? '');
    setSecurityLevel(recoverableDraft.securityLevel || 'internal');
    const restored = getDocumentLanguages(recoverableDraft);
    setDefaultLang(restored.defaultLang);
    setActiveLang(restored.defaultLang);
    setTranslations(restored.translations);
    setSenderOrg(recoverableDraft.senderOrg ?? '');
    setSenderName(recoverableDraft.senderName ?? '');
    setRecipientOrg(recoverableDraft.recipientOrg ?? '');
    setRecipientName(recoverableDraft.recipientName ?? '');
    setRecipientEmail(recoverableDraft.recipientEmail ?? '');
    setRecipientMemberIds(recoverableDraft.recipientMemberIds ?? []);
    setCcLine(recoverableDraft.ccLine ?? '');
    setTags(normalizeTags(recoverableDraft.tags));
    setDesign({ ...DEFAULT_DOCUMENT_DESIGN, ...(recoverableDraft.design || {}) });
    setSelectedApproverIds([...(recoverableDraft.selectedApproverIds ?? [])]);
    lastSavedFingerprintRef.current = computeDraftFingerprint(recoverableDraft);
    setRecoverableDraft(null);
    setFeedback(t.composer.autosaveRestoredNotice);
  };

  const handleDiscardAutosavedDraft = async () => {
    await localDb.deleteAutosaveDraft(draftKey);
    setRecoverableDraft(null);
  };

  const previewApprovalSteps: ApprovalStep[] = useMemo(() => {
    return selectedApproverIds.map((id, idx) => {
      const m = approvableMembers.find((mem) => mem.id === id);
      return {
        order: idx + 1,
        roleLabel: idx === selectedApproverIds.length - 1 ? '결재' : '검토',
        approverId: id,
        approverName: m?.fullName || id,
        status: 'pending',
      };
    });
  }, [approvableMembers, selectedApproverIds]);

  const handleAutoNumber = (nextBranch?: string) => {
    const targetBranch = nextBranch || branchCode;
    const generated = generateOfficialDocNumber({
      branchCode: targetBranch,
      year: new Date().getFullYear(),
      existingDocNumbers: existingDocuments.map((d) => d.docNumber),
    });
    setDocNumber(generated);
  };

  const handleApplyTemplate = (tplId: string) => {
    const tpl = templates.find((item) => item.id === tplId);
    if (!tpl) return;
    setCategory(tpl.category ?? '');
    setSecurityLevel(tpl.securityLevel || 'internal');
    setTitle(tpl.defaultTitle ?? '');
    setBodyHtml(tpl.bodyHtml ?? '');
    setDesign({ ...DEFAULT_DOCUMENT_DESIGN, ...(tpl.design || {}) });
    setTags(normalizeTags(tpl.tags ?? []));
    setFeedback(`${tpl.name}`);
  };

  const handleAddTag = (rawValue?: string) => {
    const source = rawValue ?? tagInput;
    const pieces = source.split(',');
    const next = normalizeTags([...tags, ...pieces]);
    setTags(next);
    setTagInput('');
  };

  const handleTogglePresetTag = (preset: string) => {
    const exists = tags.some((item) => item.toLowerCase() === preset.toLowerCase());
    if (exists) {
      setTags((prev) => prev.filter((item) => item.toLowerCase() !== preset.toLowerCase()));
    } else {
      setTags((prev) => normalizeTags([...prev, preset]));
    }
  };

  const handleRemoveTag = (target: string) => {
    setTags((prev) => prev.filter((item) => item.toLowerCase() !== target.toLowerCase()));
  };

  const handleToggleApprover = (memberId: string) => {
    setSelectedApproverIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  };

  const handleAutoDraft = async () => {
    const source = translations[defaultLang];
    const targets = DOCUMENT_LANGUAGES.filter((lang) => lang !== defaultLang && translations[lang]);
    if (!source || !source.title.trim() || targets.length === 0) {
      setError(t.paper.titleRequired);
      return;
    }
    if (targets.some((lang) => translations[lang]?.title || translations[lang]?.bodyHtml) &&
        !window.confirm(t.paper.overwriteConfirm)) return;
    const before = JSON.stringify(translations);
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const results = await Promise.all(targets.map((targetLang) =>
        apiClient.translateDocument({
          title: source.title, htmlContent: source.bodyHtml, sourceLang: defaultLang, targetLang,
        })
      ));
      if (JSON.stringify(translationsRef.current) !== before) {
        setError(t.paper.translationChanged);
        return;
      }
      setTranslations((prev) => {
        const next = { ...prev };
        targets.forEach((lang, index) => {
          next[lang] = { title: results[index].translatedTitle, bodyHtml: results[index].translatedHtml };
        });
        return next;
      });
      setFeedback(t.paper.mockNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (submitForApproval: boolean) => {
    setError('');
    setFeedback('');
    if (DOCUMENT_LANGUAGES.some((lang) => translations[lang] && !translations[lang]!.title.trim())) {
      setError(t.paper.titleRequired);
      return;
    }
    if (approversLoading || approversError) {
      setError(approversError || t.common.loading);
      return;
    }
    if (submitForApproval && previewApprovalSteps.length === 0) {
      setError('전자결재 상신 시 결재자를 최소 1명 이상 선택해 주세요.');
      return;
    }
    const snapshotAtSave = latestDraftRef.current;
    setBusy(true);
    try {
      const saved = await onSaveDocument({
        id: docId,
        docNumber: docNumber.trim(),
        branchCode,
        direction: 'outbound',
        category,
        title: translations[defaultLang]!.title.trim(),
        defaultLang,
        translations,
        senderName: senderName.trim(),
        senderOrg: senderOrg.trim(),
        recipientName: recipientName.trim(),
        recipientOrg: recipientOrg.trim(),
        recipientEmail: recipientEmail.trim(),
        recipientMemberIds,
        ccLine: ccLine.trim(),
        tags,
        bodyHtml: translations[defaultLang]!.bodyHtml,
        securityLevel,
        status: submitForApproval ? 'pending_approval' : 'draft',
        layoutPreset: normalizeLayoutPreset(design.layoutPreset),
        design,
        approvalSteps: previewApprovalSteps,
      });
      if (saved) {
        const previousKey = getAutosaveDraftKey(docId);
        const savedKey = getAutosaveDraftKey(saved.id);
        setDocId(saved.id);
        setDocNumber(saved.docNumber);
        lastSavedFingerprintRef.current = computeDraftFingerprint({
          ...snapshotAtSave,
          docId: saved.id,
          docNumber: saved.docNumber,
        });
        setRecoverableDraft(null);
        await localDb.deleteAutosaveDraft(previousKey);
        if (savedKey !== previousKey) {
          await localDb.deleteAutosaveDraft(savedKey);
        }
        setFeedback(submitForApproval ? t.composer.submittedSuccess : t.composer.savedSuccess);
        if (submitForApproval) {
          onOpenSavedDocument(saved.id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateName.trim()) return;
    setBusy(true);
    try {
      await onSaveTemplate({
        name: templateName.trim(),
        category,
        description: templateDesc.trim() || `${category} 템플릿`,
        defaultTitle: title.trim() || templateName.trim(),
        bodyHtml,
        layoutPreset: normalizeLayoutPreset(design.layoutPreset),
        design,
        securityLevel,
        tags,
        isSystem: false,
      });
      setTemplateName('');
      setTemplateDesc('');
      setShowTemplateDialog(false);
      setFeedback(t.composer.templateSaved);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title={t.composer.title}
        actions={
          <>
            <Button type="button" variant="primary" size="md" onClick={onCreateNewDocument}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              {t.common.newDocument}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              aria-label={t.composer.saveTemplateBtn}
              title={t.composer.saveTemplateBtn}
              onClick={() => setShowTemplateDialog(true)}
            >
              <BookmarkPlus className="w-4 h-4" aria-hidden="true" />
              {t.composer.saveTemplateBtn}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={busy}
              aria-label={t.composer.saveDraftBtn}
              title={t.composer.saveDraftBtn}
              onClick={() => handleSave(false)}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {t.composer.saveDraftBtn}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              aria-label={t.composer.tabPreview}
              title={t.composer.tabPreview}
              aria-pressed={mode === 'preview'}
              className="aria-pressed:bg-[var(--kcn-accent-soft)] aria-pressed:text-[var(--kcn-accent)]"
              onClick={() => setMode((current) => current === 'preview' ? 'write' : 'preview')}
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="md"
              aria-label={t.common.print}
              title={t.common.print}
              onClick={() => {
                if (mode === 'preview') {
                  window.print();
                  return;
                }
                printAfterPreviewRef.current = true;
                setMode('preview');
              }}
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={busy}
              onClick={() => handleSave(true)}
            >
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              {t.composer.submitApprovalBtn}
            </Button>
          </>
        }
      />

      {/* Document Utility Controls */}
      <div className="grid grid-cols-1 lg:items-center gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 w-full min-w-0">
          {/* Estimated A4 Page Count Badge */}
          <Badge
            variant={pageMetrics.estimatedPages > 1 ? 'warn' : 'default'}
            aria-live="polite"
            className="font-mono tabular-nums whitespace-nowrap shrink-0"
          >
            {formatPageCountLabel(
              pageMetrics.estimatedPages > 1
                ? t.composer.pageCountOverflow
                : t.composer.pageCountSingle,
              pageMetrics.estimatedPages
            )}
          </Badge>

          {/* Page Zoom Slider (50% - 150%) */}
          <div
            role="group"
            aria-label={t.composer.zoomLabel}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-1.5 sm:px-2 py-1 min-h-[40px] sm:min-h-0 shrink-0"
          >
            <button
              type="button"
              aria-label={t.composer.zoomOut}
              title={t.composer.zoomOut}
              disabled={pageZoom <= 50}
              onClick={() => setPageZoom((prev) => Math.max(50, prev - 10))}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)] hover:text-[var(--kcn-text)] disabled:opacity-35 transition-colors cursor-pointer shrink-0"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <input
              type="range"
              min={50}
              max={150}
              step={5}
              value={pageZoom}
              aria-label={t.composer.zoomLabel}
              onChange={(e) => setPageZoom(Number(e.target.value))}
              className="hidden sm:block w-20 sm:w-28 h-1.5 accent-[var(--kcn-accent)] cursor-pointer"
            />
            <button
              type="button"
              aria-label={t.composer.zoomIn}
              title={t.composer.zoomIn}
              disabled={pageZoom >= 150}
              onClick={() => setPageZoom((prev) => Math.min(150, prev + 10))}
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)] hover:text-[var(--kcn-text)] disabled:opacity-35 transition-colors cursor-pointer shrink-0"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t.composer.zoomReset}
              title={t.composer.zoomReset}
              onClick={() => setPageZoom(100)}
              className="min-w-[42px] px-1.5 py-0.5 rounded text-center font-mono text-xs font-medium tabular-nums text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer shrink-0"
            >
              {pageZoom}%
            </button>
          </div>

          <select
            aria-label={t.composer.loadTemplateLabel}
            value=""
            onChange={(e) => {
              if (e.target.value) handleApplyTemplate(e.target.value);
            }}
            className="w-full min-w-0 sm:w-auto min-h-[40px] sm:min-h-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-2.5 sm:px-3.5 py-2 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            <option value="">{t.composer.loadTemplateLabel}...</option>
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                [{tpl.category}] {tpl.name}
              </option>
            ))}
          </select>

        </div>
      </div>

      {/* Per-Document Design Preset Selector Bar */}
      <section
        aria-label={t.design.selectorBarTitle}
        className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 sm:px-4 py-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--kcn-text)]">
            <Palette className="w-3.5 h-3.5 text-[var(--kcn-accent)]" aria-hidden="true" />
            <span>{t.design.selectorBarTitle}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={design.showApprovalBox !== false}
                onChange={(e) =>
                  setDesign((prev) => ({ ...prev, showApprovalBox: e.target.checked }))
                }
                className="w-3.5 h-3.5 accent-[var(--kcn-accent)]"
              />
              <span>{t.design.showApprovalBoxLabel}</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-6 gap-2 sm:gap-2.5">
          {/* Layout Preset Selector */}
          <div>
            <label
              htmlFor="composer-layout-preset"
              className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1"
            >
              {t.design.layoutPresetLabel}
            </label>
            <Select
              id="composer-layout-preset"
              aria-label={t.design.layoutPresetLabel}
              value={normalizeLayoutPreset(design.layoutPreset)}
              onChange={(e) =>
                setDesign((prev) =>
                  switchLayoutPresetDesign(
                    prev,
                    e.target.value as DocumentLayoutPreset,
                    designLibrary
                  )
                )
              }
              className="rounded-lg border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs"
              options={[
                { value: 'kcn-standard', label: t.design.layoutPresetKcn },
                { value: 'kr-official', label: t.design.layoutPresetKr },
                { value: 'id-dinas', label: t.design.layoutPresetId },
              ]}
            />
          </div>

          {/* Header Preset Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1">
              {t.design.selectHeaderPreset}
            </label>
            <select
              aria-label={t.design.selectHeaderPreset}
              value={
                !design.headerPresetId || design.headerPresetId === NO_SECTION_PRESET_ID
                  ? ''
                  : design.headerPresetId
              }
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setDesign((prev) => applyHeaderPresetToDesign(prev, null, designLibrary.assets));
                } else {
                  const found = designLibrary.headerPresets.find((p) => p.id === val);
                  if (found) {
                    setDesign((prev) => applyHeaderPresetToDesign(prev, found, designLibrary.assets));
                  }
                }
              }}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            >
              <option value="">{t.design.legacyHeaderOption}</option>
              {designLibrary.headerPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Footer Preset Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1">
              {t.design.selectFooterPreset}
            </label>
            <select
              aria-label={t.design.selectFooterPreset}
              disabled={normalizeLayoutPreset(design.layoutPreset) === 'id-dinas'}
              value={
                normalizeLayoutPreset(design.layoutPreset) === 'id-dinas' ||
                !design.footerPresetId ||
                design.footerPresetId === NO_SECTION_PRESET_ID
                  ? ''
                  : design.footerPresetId
              }
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setDesign((prev) => applyFooterPresetToDesign(prev, null, designLibrary.assets));
                } else {
                  const found = designLibrary.footerPresets.find((p) => p.id === val);
                  if (found) {
                    setDesign((prev) => applyFooterPresetToDesign(prev, found, designLibrary.assets));
                  }
                }
              }}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] disabled:opacity-50"
            >
              <option value="">
                {normalizeLayoutPreset(design.layoutPreset) === 'id-dinas'
                  ? '푸터 미사용 (Surat Dinas)'
                  : t.design.legacyFooterOption}
              </option>
              {normalizeLayoutPreset(design.layoutPreset) !== 'id-dinas' &&
                designLibrary.footerPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Official Seal Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1">
              {t.design.selectSealAsset}
            </label>
            <select
              aria-label={t.design.selectSealAsset}
              value={!design.showSeal ? '__none__' : design.sealAssetId || '__text__'}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__none__') {
                  setDesign((prev) => ({
                    ...applySealAssetToDesign(prev, null),
                    showSeal: false,
                  }));
                } else if (val === '__text__') {
                  setDesign((prev) => ({
                    ...applySealAssetToDesign(prev, null),
                    showSeal: true,
                  }));
                } else {
                  const found = designLibrary.assets.find((a) => a.id === val);
                  if (found) {
                    setDesign((prev) => applySealAssetToDesign(prev, found));
                  }
                }
              }}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            >
              <option value="__text__">{t.design.textSealOption}</option>
              <option value="__none__">{t.design.hideSealOption}</option>
              {designLibrary.assets
                .filter((a) => a.category !== 'background')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Background Image Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1">
              {t.design.selectBackgroundAsset}
            </label>
            <select
              aria-label={t.design.selectBackgroundAsset}
              value={design.backgroundAssetId || ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setDesign((prev) => applyBackgroundAssetToDesign(prev, null));
                } else {
                  const found = designLibrary.assets.find((a) => a.id === val);
                  if (found) {
                    setDesign((prev) => applyBackgroundAssetToDesign(prev, found));
                  }
                }
              }}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            >
              <option value="">{t.design.noBackgroundOption}</option>
              {designLibrary.assets
                .filter((a) => a.category === 'background')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Font Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--kcn-text-muted)] mb-1">
              {t.composer.designFont}
            </label>
            <select
              aria-label={t.composer.designFont}
              value={design.fontStyle}
              onChange={(e) =>
                setDesign((prev) => ({ ...prev, fontStyle: e.target.value as DocumentFontStyle }))
              }
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
            >
              <option value="sans">{t.composer.fontSans}</option>
              <option value="serif">{t.composer.fontSerif}</option>
              <option value="times">{t.composer.fontTimes}</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--kcn-border-strong)] pt-2.5">
          <div
            role="group"
            aria-label={t.paper.languages}
            className="flex flex-wrap items-center gap-x-2.5 gap-y-2"
          >
            <span className="text-xs font-semibold text-[var(--kcn-text)]">{t.paper.languages}</span>
            {DOCUMENT_LANGUAGES.map((lang) => (
              <label key={lang} className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--kcn-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(translations[lang])}
                  disabled={busy || lang === defaultLang}
                  onChange={(event) => {
                    if (event.target.checked) {
                      setTranslations((prev) => ({ ...prev, [lang]: { title: '', bodyHtml: '' } }));
                    } else if (window.confirm(t.paper.removeLanguageConfirm)) {
                      setTranslations((prev) => {
                        const next = { ...prev };
                        delete next[lang];
                        return next;
                      });
                      if (activeLang === lang) {
                        stopDictation();
                        setActiveLang(defaultLang);
                      }
                    }
                  }}
                  className="h-3.5 w-3.5 accent-[var(--kcn-accent)]"
                />
                {lang.toUpperCase()}
              </label>
            ))}
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--kcn-text-muted)]">
              <span>{t.paper.defaultLanguage}</span>
              <select
                value={defaultLang}
                disabled={busy}
                onChange={(event) => setDefaultLang(event.target.value as Locale)}
                className="rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-1.5 py-1 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
              >
                {DOCUMENT_LANGUAGES.filter((lang) => translations[lang]).map((lang) => (
                  <option key={lang} value={lang}>{lang.toUpperCase()}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleAutoDraft}
              disabled={busy || DOCUMENT_LANGUAGES.filter((lang) => translations[lang]).length < 2}
              className="rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2 py-1 text-xs font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] disabled:opacity-50 transition-colors"
            >
              {t.paper.autoDraft}
            </button>
          </div>

          <div
            role="group"
            aria-label={t.paper.editLanguage}
            className="flex flex-wrap items-center gap-1.5 sm:ml-auto"
          >
            {DOCUMENT_LANGUAGES.filter((lang) => translations[lang]).map((lang) => (
              <button
                key={lang}
                type="button"
                aria-pressed={activeLang === lang}
                disabled={busy}
                onClick={() => {
                  stopDictation();
                  setActiveLang(lang);
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeLang === lang
                    ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                    : 'border-[var(--kcn-border-strong)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)]'
                }`}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </section>

      {recoverableDraft && (
        <div
          role="region"
          aria-label={t.composer.autosaveRestoreTitle}
          className="rounded-xl border border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] px-5 py-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-sm space-y-1 min-w-0">
            <div className="font-bold text-[var(--kcn-text)]">{t.composer.autosaveRestoreTitle}</div>
            <div className="text-xs text-[var(--kcn-text-muted)] font-mono tabular-nums truncate">
              {recoverableDraft.title || recoverableDraft.docNumber} ·{' '}
              {(recoverableDraft.savedAt || '').slice(0, 19).replace('T', ' ')}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscardAutosavedDraft}
              className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3.5 py-2 text-sm font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] transition-colors whitespace-nowrap cursor-pointer"
            >
              {t.composer.autosaveDiscardBtn}
            </button>
            <button
              type="button"
              aria-label={t.composer.autosaveRestoreBtn}
              title={t.composer.autosaveRestoreBtn}
              onClick={handleRestoreAutosavedDraft}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
          {error}
        </p>
      )}
      {feedback && (
        <p role="status" className="text-sm font-medium text-[var(--kcn-ok)]">
          {feedback}
        </p>
      )}

      {/* TAB 1: Direct WYSIWYG Official Document Paper Canvas */}
      {mode === 'write' && (
        <div className="w-full space-y-5">
          <ZoomablePaperStage zoomPercent={pageZoom}>
            <ComposerPaperCanvas
              key={activeLang}
              contentLanguage={activeLang}
              t={t}
              groups={groups}
              docNumber={docNumber}
              branchCode={branchCode}
              securityLevel={securityLevel}
              title={title}
              senderOrg={senderOrg}
              senderName={senderName}
              recipientOrg={recipientOrg}
              recipientName={recipientName}
              recipientEmail={recipientEmail}
              ccLine={ccLine}
              bodyHtml={bodyHtml}
              design={design}
              approvalSteps={previewApprovalSteps}
              documentStatus={editingDocument?.status ?? 'draft'}
              editorRef={editorRef}
              paperRef={composerPaperRef}
              pageBreakOffsetsPx={pageMetrics.pageBreakOffsetsPx}
              speechLang={speechLang}
              isDictating={isDictating}
              interimTranscript={interimTranscript}
              voiceError={voiceError}
              onChangeDocNumber={setDocNumber}
              onAutoNumber={handleAutoNumber}
              onChangeBranchCode={handleChangeBranchCode}
              onChangeSecurityLevel={setSecurityLevel}
              onChangeTitle={setTitle}
              onChangeSenderOrg={setSenderOrg}
              onChangeSenderName={setSenderName}
              onChangeRecipientOrg={(value) => {
                setRecipientOrg(value);
                setRecipientMemberIds([]);
              }}
              onChangeRecipientName={(value) => {
                setRecipientName(value);
                setRecipientMemberIds([]);
              }}
              onChangeRecipientEmail={(value) => {
                setRecipientEmail(value);
                setRecipientMemberIds([]);
              }}
              onChangeCcLine={setCcLine}
              onChangeBodyHtml={setBodyHtml}
              onToggleDictation={handleToggleDictation}
              onOpenDirectory={(target) => setDirectoryTarget(target)}
              onFocusApprovalSection={() => {
                approvalSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            />
          </ZoomablePaperStage>

          {/* Compact Workflow Settings (Approval Line · Category · Document Tags) */}
          <div
            ref={approvalSectionRef}
            className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-5"
          >
            {/* Electronic Approval Line Selector */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-[var(--kcn-text)]">
                {t.composer.approversLabel}
              </div>
              <div className="space-y-1.5">
                {approversLoading && <p role="status">{t.common.loading}</p>}
                {approversError && <p role="alert" className="text-[var(--kcn-danger)]">{approversError}</p>}
                {approvableMembers.map((m) => (
                  <label
                    key={m.id}
                    className="flex items-center justify-between gap-2 text-xs text-[var(--kcn-text)] cursor-pointer py-1"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedApproverIds.includes(m.id)}
                        onChange={() => handleToggleApprover(m.id)}
                        className="w-3.5 h-3.5 rounded accent-[var(--kcn-accent)] cursor-pointer shrink-0"
                      />
                      <span className="truncate">
                        {m.fullName}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-[var(--kcn-text-subtle)] shrink-0">
                      {branchCode}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Category & Document Tags */}
            <div className="space-y-3.5">
              <div>
                <label htmlFor="c-cat" className="block text-xs font-bold text-[var(--kcn-text)] mb-1.5">
                  {t.composer.category}
                </label>
                <input
                  id="c-cat"
                  type="text"
                  value={category ?? ''}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-1.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="c-tag-input" className="block text-xs font-bold text-[var(--kcn-text)]">
                  {t.composer.tagsLabel}
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="c-tag-input"
                    type="text"
                    value={tagInput ?? ''}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder={t.composer.tagsPlaceholder}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-1.5 text-xs text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
                  />
                  <button
                    type="button"
                    title={t.composer.addTagBtn}
                    aria-label={t.composer.addTagBtn}
                    onClick={() => handleAddTag()}
                    disabled={!tagInput.trim()}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.composer.tagsLabel}>
                  {PRESET_DOCUMENT_TAGS.map((preset) => {
                    const active = tags.some((item) => item.toLowerCase() === preset.toLowerCase());
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleTogglePresetTag(preset)}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                            : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() => handleRemoveTag(tag)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-accent-soft)] px-2 py-0.5 text-[11px] font-mono text-[var(--kcn-text)] hover:border-[var(--kcn-danger)] hover:text-[var(--kcn-danger)] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>#{tag}</span>
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Full A4 Preview */}
      {mode === 'preview' && (
        <div ref={previewPaperHostRef} className="w-full">
          <p className="mb-2 text-xs text-[var(--kcn-text-muted)]">{t.paper.previewNote}</p>
          <ZoomablePaperStage zoomPercent={pageZoom}>
            <ScaledA4Preview>
              <OfficialDocPaper
                paper={t.paper}
                contentLanguage={activeLang}
                docNumber={docNumber}
                title={title || t.paper.untitled}
                senderName={senderName}
                senderOrg={senderOrg}
                recipientName={recipientName}
                recipientOrg={recipientOrg}
                ccLine={ccLine}
                securityLevel={securityLevel}
                bodyHtml={bodyHtml}
                layoutPreset={design.layoutPreset}
                attachmentsCount={editingDocument?.attachments?.length ?? 0}
                design={design}
                approvalSteps={previewApprovalSteps}
                documentStatus={editingDocument?.status ?? 'draft'}
                fullPage
                verificationToken={
                  editingDocument
                    ? extractVerificationToken(editingDocument.dispatches, editingDocument.verificationToken)
                    : undefined
                }
              />
            </ScaledA4Preview>
          </ZoomablePaperStage>
        </div>
      )}

      {/* Member Roster & Group Directory Picker Modal */}
      {directoryTarget && (
        <RecipientDirectoryModal
          t={t}
          target={directoryTarget}
          members={members}
          groups={groups}
          currentCcLine={ccLine}
          onSelectRecipient={(sel) => {
            setRecipientOrg(sel.recipientOrg);
            setRecipientName(sel.recipientName);
            setRecipientMemberIds(sel.recipientMemberIds);
            if (sel.recipientEmail) {
              setRecipientEmail(sel.recipientEmail);
            }
          }}
          onChangeCcLine={setCcLine}
          onClose={() => setDirectoryTarget(null)}
        />
      )}

      {/* Save as Template Modal */}
      {showTemplateDialog && (
        <ComposerSaveTemplateModal
          t={t}
          templateName={templateName}
          templateDesc={templateDesc}
          busy={busy}
          onChangeName={setTemplateName}
          onChangeDesc={setTemplateDesc}
          onSubmit={handleCreateTemplate}
          onClose={() => setShowTemplateDialog(false)}
        />
      )}
    </div>
  );
};
