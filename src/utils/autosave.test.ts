import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';
import {
  AUTOSAVE_INTERVAL_MS,
  computeDraftFingerprint,
  getAutosaveDraftKey,
  shouldPromptDraftRestore,
  type ComposerAutosaveDraft,
  type ComposerDraftSnapshot,
} from './autosave';

function makeSnapshot(overrides: Partial<ComposerDraftSnapshot> = {}): ComposerDraftSnapshot {
  return {
    docNumber: 'KCN-HQ-2026-0009',
    branchCode: 'HQ',
    category: '협조요청',
    securityLevel: 'internal',
    title: 'Draft Title',
    senderOrg: '한국센터글로벌네트워크 중앙본부',
    senderName: '김서연',
    recipientOrg: 'KCN Jakarta',
    recipientName: 'Budi Santoso',
    recipientEmail: 'budi@koreancenter.net',
    recipientMemberIds: [],
    ccLine: '',
    tags: ['Notice'],
    bodyHtml: '<p>Hello world</p>',
    design: { ...DEFAULT_DOCUMENT_DESIGN },
    selectedApproverIds: ['mem-hq-001'],
    ...overrides,
  };
}

test('AUTOSAVE_INTERVAL_MS is 30 seconds and keys scope by docId', () => {
  assert.equal(AUTOSAVE_INTERVAL_MS, 30_000);
  assert.equal(getAutosaveDraftKey(undefined), 'new');
  assert.equal(getAutosaveDraftKey('doc-2026-0001'), 'doc:doc-2026-0001');
});

test('computeDraftFingerprint detects edits across title, body, tags, and design', () => {
  const base = makeSnapshot();
  const same = makeSnapshot();
  const changedTitle = makeSnapshot({ title: 'Edited Title' });
  const changedTag = makeSnapshot({ tags: ['Notice', 'Urgent'] });
  const changedRecipients = makeSnapshot({ recipientMemberIds: ['mem-jkt-001'] });

  assert.equal(computeDraftFingerprint(base), computeDraftFingerprint(same));
  assert.notEqual(computeDraftFingerprint(base), computeDraftFingerprint(changedTitle));
  assert.notEqual(computeDraftFingerprint(base), computeDraftFingerprint(changedTag));
  assert.notEqual(computeDraftFingerprint(base), computeDraftFingerprint(changedRecipients));
});

test('shouldPromptDraftRestore prompts only when draft differs and is newer than server version', () => {
  const base = makeSnapshot();
  const baseFp = computeDraftFingerprint(base);

  assert.equal(shouldPromptDraftRestore(null, baseFp), false);

  const identicalSaved: ComposerAutosaveDraft = {
    ...base,
    id: 'new',
    savedAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(shouldPromptDraftRestore(identicalSaved, baseFp), false);

  const newerEdited: ComposerAutosaveDraft = {
    ...makeSnapshot({ title: 'Unsaved local change' }),
    id: 'doc:doc-1',
    docId: 'doc-1',
    savedAt: '2026-11-26T10:05:00Z',
  };
  assert.equal(
    shouldPromptDraftRestore(newerEdited, baseFp, '2026-11-26T10:00:00Z'),
    true
  );

  // Older than serverUpdatedAt should not prompt
  assert.equal(
    shouldPromptDraftRestore(newerEdited, baseFp, '2026-11-26T10:10:00Z'),
    false
  );
});
