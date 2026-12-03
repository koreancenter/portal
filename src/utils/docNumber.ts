import type { OfficialDocument, SecurityLevel, DocumentDirection, DocumentStatus } from '../types';

export interface DocNumberOptions {
  branchCode: string;
  year: number;
  existingDocNumbers: string[];
  prefix?: string;
}

/**
 * Generates a deterministic, collision-free official document number:
 * KCN-{BRANCH}-{YYYY}-{NNNN}
 */
export function generateOfficialDocNumber({
  branchCode,
  year,
  existingDocNumbers,
  prefix = 'KCN',
}: DocNumberOptions): string {
  const cleanBranch = (branchCode || 'HQ').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'HQ';
  const pattern = new RegExp(`^${prefix}-${cleanBranch}-${year}-(\\d{4,})$`);

  let maxSeq = 0;
  for (const num of existingDocNumbers) {
    if (typeof num !== 'string') continue;
    const match = pattern.exec(num.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}-${cleanBranch}-${year}-${nextSeq}`;
}

/**
 * Sanitizes and deduplicates an array of document tags (max 10 tags, 32 chars each).
 */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, 32);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 10) break;
  }

  return out;
}

/**
 * Extracts all unique tags sorted alphabetically from a list of official documents.
 */
export function collectAvailableTags(documents: OfficialDocument[]): string[] {
  const byLower = new Map<string, string>();
  for (const doc of documents) {
    for (const tag of doc.tags ?? []) {
      const trimmed = tag.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (!byLower.has(lower)) {
        byLower.set(lower, trimmed);
      }
    }
  }
  return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
}

export interface DocumentSearchFilter {
  query: string;
  direction?: DocumentDirection | 'all';
  status?: DocumentStatus | 'all';
  securityLevel?: SecurityLevel | 'all';
  branchCode?: string | 'all';
  tag?: string | 'all';
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterDocuments(
  documents: OfficialDocument[],
  filter: DocumentSearchFilter
): OfficialDocument[] {
  const q = filter.query.trim().toLowerCase();
  const targetTag = filter.tag && filter.tag !== 'all' ? filter.tag.trim().toLowerCase() : null;

  return documents.filter((doc) => {
    if (filter.direction && filter.direction !== 'all' && doc.direction !== filter.direction) {
      return false;
    }
    if (filter.status && filter.status !== 'all' && doc.status !== filter.status) {
      return false;
    }
    if (
      filter.securityLevel &&
      filter.securityLevel !== 'all' &&
      doc.securityLevel !== filter.securityLevel
    ) {
      return false;
    }
    if (filter.branchCode && filter.branchCode !== 'all' && doc.branchCode !== filter.branchCode) {
      return false;
    }
    if (targetTag) {
      const docTags = (doc.tags ?? []).map((t) => t.trim().toLowerCase());
      if (!docTags.includes(targetTag)) {
        return false;
      }
    }

    if (!q) return true;

    const haystacks = [
      doc.docNumber,
      doc.title,
      doc.category,
      doc.senderName,
      doc.senderOrg,
      doc.recipientName,
      doc.recipientOrg,
      doc.recipientEmail,
      ...(doc.tags ?? []),
      stripHtmlToText(doc.bodyHtml),
    ];

    return haystacks.some((field) => field.toLowerCase().includes(q));
  });
}
