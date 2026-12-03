import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_DOCUMENTS } from '../data/seedData';
import {
  applyBulkDocumentAction,
  toggleDocumentSelection,
  toggleSelectAllVisible,
} from './docBulk';

test('toggleDocumentSelection adds and removes IDs cleanly', () => {
  const step1 = toggleDocumentSelection([], 'doc-1');
  assert.deepEqual(step1, ['doc-1']);
  const step2 = toggleDocumentSelection(step1, 'doc-2');
  assert.deepEqual(step2, ['doc-1', 'doc-2']);
  const step3 = toggleDocumentSelection(step2, 'doc-1');
  assert.deepEqual(step3, ['doc-2']);
});

test('toggleSelectAllVisible selects all visible docs or deselects them while preserving hidden selections', () => {
  const selectedAll = toggleSelectAllVisible(['doc-hidden'], ['doc-1', 'doc-2']);
  assert.deepEqual(selectedAll, ['doc-hidden', 'doc-1', 'doc-2']);

  const deselectedVisible = toggleSelectAllVisible(selectedAll, ['doc-1', 'doc-2']);
  assert.deepEqual(deselectedVisible, ['doc-hidden']);
});

test('applyBulkDocumentAction archives selected documents with updated timestamp', () => {
  const docs = structuredClone(SEED_DOCUMENTS);
  const ts = '2026-11-26T12:00:00Z';
  const result = applyBulkDocumentAction(docs, ['doc-2026-0001', 'doc-2026-0002'], 'archive', ts);

  assert.deepEqual(result.affectedIds, ['doc-2026-0001', 'doc-2026-0002']);
  assert.equal(result.documents.length, 3);
  assert.equal(result.documents[0].status, 'archived');
  assert.equal(result.documents[0].updatedAt, ts);
  assert.equal(result.documents[1].status, 'archived');
  assert.equal(result.documents[2].status, 'received');
});

test('applyBulkDocumentAction deletes selected documents cleanly', () => {
  const docs = structuredClone(SEED_DOCUMENTS);
  const result = applyBulkDocumentAction(
    docs,
    ['doc-2026-0002', 'doc-nonexistent'],
    'delete',
    '2026-11-26T12:00:00Z'
  );

  assert.deepEqual(result.affectedIds, ['doc-2026-0002']);
  assert.equal(result.documents.length, 2);
  assert.ok(!result.documents.some((d) => d.id === 'doc-2026-0002'));
});
