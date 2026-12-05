import type { DocumentDesign, DocumentTranslations, Locale, SecurityLevel } from '../types';

export const AUTOSAVE_INTERVAL_MS = 30_000;

export interface ComposerDraftSnapshot {
  docId?: string;
  docNumber: string;
  branchCode: string;
  category: string;
  securityLevel: SecurityLevel;
  title: string;
  senderOrg: string;
  senderName: string;
  recipientOrg: string;
  recipientName: string;
  recipientEmail: string;
  recipientMemberIds: string[];
  ccLine: string;
  tags: string[];
  bodyHtml: string;
  defaultLang?: Locale;
  translations?: DocumentTranslations;
  design: DocumentDesign;
  selectedApproverIds: string[];
}

export interface ComposerAutosaveDraft extends ComposerDraftSnapshot {
  id: string;
  savedAt: string;
}

export function getAutosaveDraftKey(docId?: string): string {
  return docId ? `doc:${docId}` : 'new';
}

/**
 * Deterministic fingerprint used to avoid redundant IndexedDB writes
 * when no fields changed during a 30-second interval.
 */
export function computeDraftFingerprint(draft: ComposerDraftSnapshot): string {
  return JSON.stringify({
    docNumber: draft.docNumber,
    branchCode: draft.branchCode,
    category: draft.category,
    securityLevel: draft.securityLevel,
    title: draft.title,
    senderOrg: draft.senderOrg,
    senderName: draft.senderName,
    recipientOrg: draft.recipientOrg,
    recipientName: draft.recipientName,
    recipientEmail: draft.recipientEmail,
    recipientMemberIds: draft.recipientMemberIds,
    ccLine: draft.ccLine,
    tags: draft.tags,
    bodyHtml: draft.bodyHtml,
    defaultLang: draft.defaultLang,
    translations: draft.translations,
    design: draft.design,
    selectedApproverIds: draft.selectedApproverIds,
  });
}

/**
 * Determines whether a previously autosaved IndexedDB draft should be offered for recovery.
 */
export function shouldPromptDraftRestore(
  autosaved: ComposerAutosaveDraft | null,
  currentFingerprint: string,
  serverUpdatedAt?: string
): boolean {
  if (!autosaved) return false;
  const savedFingerprint = computeDraftFingerprint(autosaved);
  if (savedFingerprint === currentFingerprint) return false;

  if (serverUpdatedAt) {
    const autosaveTime = Date.parse(autosaved.savedAt);
    const serverTime = Date.parse(serverUpdatedAt);
    if (Number.isFinite(autosaveTime) && Number.isFinite(serverTime) && autosaveTime <= serverTime) {
      return false;
    }
  }

  return true;
}
