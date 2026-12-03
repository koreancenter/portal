import type { OfficialDocument } from '../types';

export type BulkDocumentAction = 'archive' | 'delete';

export function toggleDocumentSelection(selectedIds: string[], id: string): string[] {
  if (selectedIds.includes(id)) {
    return selectedIds.filter((item) => item !== id);
  }
  return [...selectedIds, id];
}

export function toggleSelectAllVisible(selectedIds: string[], visibleIds: string[]): string[] {
  if (visibleIds.length === 0) return selectedIds;
  const selectedSet = new Set(selectedIds);
  const allVisibleSelected = visibleIds.every((id) => selectedSet.has(id));

  if (allVisibleSelected) {
    const visibleSet = new Set(visibleIds);
    return selectedIds.filter((id) => !visibleSet.has(id));
  }

  for (const id of visibleIds) {
    selectedSet.add(id);
  }
  return Array.from(selectedSet);
}

export function applyBulkDocumentAction(
  documents: OfficialDocument[],
  targetIds: string[],
  action: BulkDocumentAction,
  timestampIso: string
): { documents: OfficialDocument[]; affectedIds: string[] } {
  const uniqueIds = new Set(
    targetIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter(Boolean)
  );

  if (uniqueIds.size === 0) {
    return { documents, affectedIds: [] };
  }

  const affectedIds: string[] = [];

  if (action === 'delete') {
    const remaining: OfficialDocument[] = [];
    for (const doc of documents) {
      if (uniqueIds.has(doc.id)) {
        affectedIds.push(doc.id);
      } else {
        remaining.push(doc);
      }
    }
    return { documents: remaining, affectedIds };
  }

  // Archive action
  const updated = documents.map((doc) => {
    if (!uniqueIds.has(doc.id)) return doc;
    affectedIds.push(doc.id);
    return {
      ...doc,
      status: 'archived' as const,
      updatedAt: timestampIso,
    };
  });

  return { documents: updated, affectedIds };
}
