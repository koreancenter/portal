import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVersionDiff,
  createVersionSnapshot,
  revertDocumentToVersion,
} from './docVersions';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';
import type { OfficialDocument } from '../types';

function makeDoc(): OfficialDocument {
  return {
    id: 'doc-test-1',
    docNumber: 'KCN-HQ-2026-0099',
    branchCode: 'HQ',
    direction: 'outbound',
    category: '협조요청',
    title: '초안 제목',
    senderName: '김서연',
    senderOrg: '한국센터글로벌네트워크 중앙본부',
    recipientName: 'Budi Santoso',
    recipientOrg: 'KCN Jakarta',
    recipientEmail: 'budi@koreancenter.net',
    recipientMemberIds: [],
    ccLine: '',
    bodyHtml: '<p>초안 본문 내용입니다.</p>',
    securityLevel: 'internal',
    status: 'draft',
    design: { ...DEFAULT_DOCUMENT_DESIGN },
    approvalSteps: [],
    attachments: [],
    dispatches: [],
    versions: [],
    createdBy: 'kcn-hq-002',
    createdAt: '2026-11-20T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
  };
}

test('version snapshots and revert preserve all publication languages', () => {
  const doc = makeDoc();
  doc.defaultLang = 'ko';
  doc.translations = {
    ko: { title: doc.title, bodyHtml: doc.bodyHtml },
    en: { title: 'Title', bodyHtml: '<p>Original</p>' },
  };
  const snapshot = createVersionSnapshot(doc, {
    id: 'initial', versionNumber: 1, savedBy: 'author', savedAt: '2026-01-01', changeSummary: 'Initial',
  });
  const edited = structuredClone(doc);
  edited.versions = [snapshot];
  edited.translations!.en!.bodyHtml = '<p>Changed</p>';
  assert.ok(computeVersionDiff(doc, edited).changedFields.includes('body'));
  const result = revertDocumentToVersion(edited, 'initial', 'author', '2026-01-02');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.document.translations?.en?.bodyHtml, '<p>Original</p>');
    assert.equal(result.document.versions?.[0].translations?.en?.bodyHtml, '<p>Original</p>');
  }
});

test('computeVersionDiff identifies changed title, body, design, and security fields', () => {
  const docA = makeDoc();
  const docB: OfficialDocument = {
    ...docA,
    title: '수정된 제목',
    bodyHtml: '<p>수정된 본문입니다.</p>',
    securityLevel: 'confidential',
    design: { ...docA.design, fontStyle: 'serif' },
  };

  const diff = computeVersionDiff(docA, docB);
  assert.deepEqual(diff.changedFields, ['title', 'body', 'design', 'security']);
  assert.equal(diff.summary, 'Updated Title, Body, Design, Security');
});

test('revertDocumentToVersion restores historical fields and appends a non-destructive revert snapshot', () => {
  const doc = makeDoc();
  const v1 = createVersionSnapshot(doc, {
    id: 'ver-1',
    versionNumber: 1,
    savedBy: 'kcn-hq-002',
    savedAt: '2026-11-20T01:00:00Z',
    changeSummary: 'Initial draft',
  });

  const edited: OfficialDocument = {
    ...doc,
    title: '2차 수정 공문',
    bodyHtml: '<p>2차 수정 본문</p>',
    design: { ...doc.design, headerStyle: 'diplomatic', fontStyle: 'serif' },
    updatedAt: '2026-11-21T02:00:00Z',
    versions: [v1],
  };

  const v2 = createVersionSnapshot(edited, {
    id: 'ver-2',
    versionNumber: 2,
    savedBy: 'kcn-admin',
    savedAt: '2026-11-21T02:00:00Z',
    changeSummary: 'Updated Title, Body, Design',
  });
  edited.versions = [v2, v1];

  const missing = revertDocumentToVersion(edited, 'ver-missing', 'kcn-admin', '2026-11-22T00:00:00Z');
  assert.equal(missing.ok, false);

  const reverted = revertDocumentToVersion(edited, 'ver-1', 'kcn-admin', '2026-11-22T03:00:00Z');
  assert.equal(reverted.ok, true);
  if (reverted.ok) {
    assert.equal(reverted.document.title, '초안 제목');
    assert.equal(reverted.document.bodyHtml, '<p>초안 본문 내용입니다.</p>');
    assert.equal(reverted.document.design.fontStyle, 'sans');
    assert.equal(reverted.document.versions?.length, 3);
    assert.equal(reverted.document.versions?.[0].versionNumber, 3);
    assert.equal(reverted.document.versions?.[0].changeSummary, 'Reverted to v1');
  }
});

test('computeVersionDiff and revertDocumentToVersion track and restore document tags', () => {
  const docV1: OfficialDocument = {
    ...makeDoc(),
    tags: ['Notice'],
  };
  const v1 = createVersionSnapshot(docV1, {
    id: 'ver-tags-1',
    versionNumber: 1,
    savedBy: 'kcn-hq-002',
    savedAt: '2026-11-20T01:00:00Z',
    changeSummary: 'Initial draft',
  });
  const docV2: OfficialDocument = {
    ...docV1,
    tags: ['Urgent', 'Confidential'],
    versions: [v1],
  };

  const diff = computeVersionDiff(docV1, docV2);
  assert.deepEqual(diff.changedFields, ['tags']);
  assert.equal(diff.summary, 'Updated Tags');

  const reverted = revertDocumentToVersion(docV2, 'ver-tags-1', 'kcn-admin', '2026-11-22T04:00:00Z');
  assert.equal(reverted.ok, true);
  if (reverted.ok) {
    assert.deepEqual(reverted.document.tags, ['Notice']);
  }
});
