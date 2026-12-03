import type { ApprovalStep, AuthUser, Member, OfficialDocument } from '../types';

const FALLBACK_APP_ORIGIN = 'https://portal.koreancenter.net';

function isAllowedAppHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'koreancenter.net' ||
    host.endsWith('.koreancenter.net') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.run.app')
  );
}

/**
 * Resolves a trusted origin for outbound emails (password reset & document verification links).
 * Rejects spoofed Host headers by allowing only configured APP_URL or verified portal hostnames.
 */
export function resolveSafeAppOrigin(configuredUrl?: string | null, candidateOrigin?: string | null): string {
  const tryParseOrigin = (raw: string | undefined | null, enforceHostAllowlist: boolean): string | null => {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      if (parsed.username || parsed.password) return null;
      if (enforceHostAllowlist && !isAllowedAppHostname(parsed.hostname)) return null;
      return parsed.origin;
    } catch {
      return null;
    }
  };

  return (
    tryParseOrigin(configuredUrl, false) ||
    tryParseOrigin(candidateOrigin, true) ||
    FALLBACK_APP_ORIGIN
  );
}

/**
 * Sanitizes client-submitted approval steps when creating or editing a document.
 * Forces every step back to `pending`, strips forged `actedAt`/`comment` fields,
 * and verifies that each approver exists and holds an active admin/approver account.
 */
export function sanitizeSubmittedApprovalSteps(
  rawSteps: unknown,
  members: ReadonlyArray<Pick<Member, 'id' | 'fullName' | 'role' | 'status'>>
): ApprovalStep[] {
  if (!Array.isArray(rawSteps)) return [];

  const eligibleById = new Map<string, Pick<Member, 'id' | 'fullName' | 'role' | 'status'>>();
  for (const m of members) {
    if (
      (m.role === 'admin' || m.role === 'approver') &&
      m.status === 'active'
    ) {
      eligibleById.set(m.id, m);
    }
  }

  const seen = new Set<string>();
  const clean: ApprovalStep[] = [];

  for (const entry of rawSteps.slice(0, 10)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Partial<ApprovalStep>;
    const approverId = typeof rec.approverId === 'string' ? rec.approverId.trim() : '';
    if (!approverId || seen.has(approverId)) continue;
    const member = eligibleById.get(approverId);
    if (!member) continue;
    seen.add(approverId);

    const rawLabel = typeof rec.roleLabel === 'string' ? rec.roleLabel.trim().slice(0, 30) : '';
    clean.push({
      order: clean.length + 1,
      roleLabel: rawLabel || '결재',
      approverId: member.id,
      approverName: member.fullName,
      status: 'pending',
    });
  }

  return clean;
}

/**
 * Checks whether an authenticated user may download a stored attachment key.
 * If the key is referenced by any document, the caller must be authorized to view at least one
 * referencing document (or be an admin). Unattached newly uploaded keys are limited to writers.
 */
export function canDownloadR2Attachment(
  key: string,
  user: AuthUser,
  documents: ReadonlyArray<OfficialDocument>,
  canViewDoc: (doc: OfficialDocument, u: AuthUser) => boolean
): boolean {
  if (user.role === 'admin') return true;

  const referencingDocs = documents.filter(
    (doc) =>
      doc.officialPdfKey === key ||
      doc.attachments?.some((att) => att.key === key) ||
      doc.dispatches?.some((d) => d.pdfKey === key)
  );

  if (referencingDocs.length > 0) {
    return referencingDocs.some((doc) => canViewDoc(doc, user));
  }

  return user.role === 'approver' || user.role === 'author';
}
