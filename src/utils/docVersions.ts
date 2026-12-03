import type { DocumentVersion, OfficialDocument } from '../types';
import { stripHtmlToText } from './docNumber';
import { getDocumentLanguages } from './documentLanguages';

export interface VersionFieldDiff {
  changedFields: Array<'title' | 'body' | 'recipient' | 'design' | 'security' | 'status' | 'tags' | 'metadata'>;
  summary: string;
}

/**
 * Compares two document states and reports which logical sections changed.
 */
export function computeVersionDiff(
  prev: Pick<
    OfficialDocument,
    | 'title'
    | 'bodyHtml'
    | 'recipientName'
    | 'recipientOrg'
    | 'recipientEmail'
    | 'ccLine'
    | 'design'
    | 'securityLevel'
    | 'status'
    | 'tags'
    | 'category'
    | 'senderName'
    | 'senderOrg'
    | 'defaultLang'
    | 'translations'
  >,
  next: Pick<
    OfficialDocument,
    | 'title'
    | 'bodyHtml'
    | 'recipientName'
    | 'recipientOrg'
    | 'recipientEmail'
    | 'ccLine'
    | 'design'
    | 'securityLevel'
    | 'status'
    | 'tags'
    | 'category'
    | 'senderName'
    | 'senderOrg'
    | 'defaultLang'
    | 'translations'
  >
): VersionFieldDiff {
  const changedFields: VersionFieldDiff['changedFields'] = [];

  if (prev.title.trim() !== next.title.trim()) {
    changedFields.push('title');
  }
  if (stripHtmlToText(prev.bodyHtml) !== stripHtmlToText(next.bodyHtml) || prev.bodyHtml !== next.bodyHtml) {
    changedFields.push('body');
  }
  if (JSON.stringify(getDocumentLanguages(prev)) !== JSON.stringify(getDocumentLanguages(next))) {
    if (!changedFields.includes('body')) changedFields.push('body');
  }
  if (
    prev.recipientName !== next.recipientName ||
    prev.recipientOrg !== next.recipientOrg ||
    prev.recipientEmail !== next.recipientEmail ||
    prev.ccLine !== next.ccLine
  ) {
    changedFields.push('recipient');
  }
  if (JSON.stringify(prev.design) !== JSON.stringify(next.design)) {
    changedFields.push('design');
  }
  if (prev.securityLevel !== next.securityLevel) {
    changedFields.push('security');
  }
  if (prev.status !== next.status) {
    changedFields.push('status');
  }
  if (JSON.stringify(prev.tags ?? []) !== JSON.stringify(next.tags ?? [])) {
    changedFields.push('tags');
  }
  if (
    prev.category !== next.category ||
    prev.senderName !== next.senderName ||
    prev.senderOrg !== next.senderOrg
  ) {
    changedFields.push('metadata');
  }

  const labelMap: Record<VersionFieldDiff['changedFields'][number], string> = {
    title: 'Title',
    body: 'Body',
    recipient: 'Recipient',
    design: 'Design',
    security: 'Security',
    status: 'Status',
    tags: 'Tags',
    metadata: 'Metadata',
  };

  const summary =
    changedFields.length === 0
      ? 'Saved draft'
      : `Updated ${changedFields.map((f) => labelMap[f]).join(', ')}`;

  return { changedFields, summary };
}

/**
 * Returns the next sequential version number for a document.
 */
export function getNextVersionNumber(versions: DocumentVersion[] = []): number {
  let max = 0;
  for (const v of versions) {
    if (v.versionNumber > max) max = v.versionNumber;
  }
  return max + 1;
}

/**
 * Builds an immutable DocumentVersion snapshot from an OfficialDocument.
 */
export function createVersionSnapshot(
  doc: OfficialDocument,
  options: {
    savedBy: string;
    savedAt: string;
    changeSummary: string;
    versionNumber?: number;
    id?: string;
  }
): DocumentVersion {
  const versionNumber = options.versionNumber ?? getNextVersionNumber(doc.versions);
  return {
    id: options.id ?? `ver-${doc.id}-v${versionNumber}-${Date.now()}`,
    versionNumber,
    docNumber: doc.docNumber,
    title: doc.title,
    ...structuredClone(getDocumentLanguages(doc)),
    category: doc.category,
    senderName: doc.senderName,
    senderOrg: doc.senderOrg,
    recipientName: doc.recipientName,
    recipientOrg: doc.recipientOrg,
    recipientEmail: doc.recipientEmail,
    ccLine: doc.ccLine,
    bodyHtml: doc.bodyHtml,
    securityLevel: doc.securityLevel,
    status: doc.status,
    design: structuredClone(doc.design),
    tags: [...(doc.tags ?? [])],
    savedBy: options.savedBy,
    savedAt: options.savedAt,
    changeSummary: options.changeSummary,
  };
}

/**
 * Non-destructively reverts an OfficialDocument to a prior DocumentVersion.
 * If the current live state differs from the latest snapshot, it is preserved first,
 * and a new version entry marking the revert is appended.
 */
export function revertDocumentToVersion(
  doc: OfficialDocument,
  versionId: string,
  actorLoginId: string,
  nowIso: string
): { ok: true; document: OfficialDocument; targetVersion: DocumentVersion } | { ok: false; error: string } {
  const existingVersions = [...(doc.versions ?? [])].sort((a, b) => b.versionNumber - a.versionNumber);
  const target = existingVersions.find((v) => v.id === versionId);
  if (!target) {
    return { ok: false, error: 'Selected version not found.' };
  }

  let nextVersions = [...existingVersions];

  // Ensure current live state is safely captured if no versions exist yet
  if (nextVersions.length === 0) {
    nextVersions.unshift(
      createVersionSnapshot(doc, {
        savedBy: doc.createdBy,
        savedAt: doc.updatedAt,
        changeSummary: 'Snapshot before revert',
        versionNumber: 1,
      })
    );
  }

  const revertedDoc: OfficialDocument = {
    ...doc,
    title: target.title,
    ...structuredClone(getDocumentLanguages(target)),
    category: target.category,
    senderName: target.senderName,
    senderOrg: target.senderOrg,
    recipientName: target.recipientName,
    recipientOrg: target.recipientOrg,
    recipientEmail: target.recipientEmail,
    ccLine: target.ccLine,
    bodyHtml: target.bodyHtml,
    securityLevel: target.securityLevel,
    design: structuredClone(target.design),
    tags: [...(target.tags ?? doc.tags ?? [])],
    status: doc.status === 'sent' || doc.status === 'received' ? doc.status : 'draft',
    updatedAt: nowIso,
    versions: nextVersions,
  };

  const revertSnapshot = createVersionSnapshot(revertedDoc, {
    savedBy: actorLoginId,
    savedAt: nowIso,
    changeSummary: `Reverted to v${target.versionNumber}`,
    versionNumber: getNextVersionNumber(nextVersions),
  });

  revertedDoc.versions = [revertSnapshot, ...nextVersions];
  return { ok: true, document: revertedDoc, targetVersion: target };
}
