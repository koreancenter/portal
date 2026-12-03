import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectAvailableTags,
  filterDocuments,
  generateOfficialDocNumber,
  normalizeTags,
  stripHtmlToText,
} from './docNumber';
import type { OfficialDocument } from '../types';

test('generateOfficialDocNumber increments sequence cleanly per branch and year', () => {
  const existing = ['KCN-HQ-2026-0001', 'KCN-HQ-2026-0009', 'KCN-JKT-2026-0042', 'KCN-HQ-2025-0120'];
  assert.equal(
    generateOfficialDocNumber({ branchCode: 'HQ', year: 2026, existingDocNumbers: existing }),
    'KCN-HQ-2026-0010'
  );
  assert.equal(
    generateOfficialDocNumber({ branchCode: 'jkt', year: 2026, existingDocNumbers: existing }),
    'KCN-JKT-2026-0043'
  );
  assert.equal(
    generateOfficialDocNumber({ branchCode: 'SUB', year: 2026, existingDocNumbers: existing }),
    'KCN-SUB-2026-0001'
  );
});

test('stripHtmlToText removes markup and collapses whitespace', () => {
  assert.equal(stripHtmlToText('<h1>제목</h1><p>본문&nbsp;내용 &amp; 안내</p>'), '제목 본문 내용 & 안내');
});

test('normalizeTags trims, deduplicates case-insensitively, and enforces limits', () => {
  assert.deepEqual(
    normalizeTags([' Urgent ', 'urgent', 'Meeting   Minutes', '', 123, 'Confidential']),
    ['Urgent', 'Meeting Minutes', 'Confidential']
  );
  const many = Array.from({ length: 15 }, (_, i) => `Tag-${i}`);
  assert.equal(normalizeTags(many).length, 10);
});

test('filterDocuments searches across doc number, title, recipient, tags, and HTML body', () => {
  const docs: OfficialDocument[] = [
    {
      id: 'd1',
      docNumber: 'KCN-HQ-2026-0001',
      branchCode: 'HQ',
      direction: 'outbound',
      category: '협조요청',
      title: '2026 한-인니 문화교류 포럼 협조 요청',
      senderName: '김서연',
      senderOrg: '한국센터글로벌네트워크 본부',
      recipientName: 'Budi Santoso',
      recipientOrg: 'KCN Jakarta Chapter',
      recipientEmail: 'budi@koreancenter.net',
      recipientMemberIds: ['m2'],
      ccLine: '수라바야 지부',
      bodyHtml: '<p>자카르타 컨벤션 홀 행사장 협조를 요청드립니다.</p>',
      securityLevel: 'internal',
      status: 'sent',
      tags: ['Urgent', 'Meeting Minutes'],
      design: {
        headerStyle: 'standard',
        fontStyle: 'sans',
        organizationTitle: '한국센터글로벌네트워크',
        organizationSubtitle: 'KOREAN CENTER GLOBAL NETWORK',
        addressLine: '서울특별시 종로구',
        contactLine: 'portal.koreancenter.net',
        showSeal: true,
        sealLabel: '한국센터글로벌네트워크장인',
        watermarkText: '',
        density: 'standard',
      },
      approvalSteps: [],
      attachments: [],
      dispatches: [],
      createdBy: 'kcn-admin',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ];

  assert.equal(filterDocuments(docs, { query: '0001' }).length, 1);
  assert.equal(filterDocuments(docs, { query: '컨벤션 홀' }).length, 1);
  assert.equal(filterDocuments(docs, { query: 'Meeting Minutes' }).length, 1);
  assert.equal(filterDocuments(docs, { query: '', tag: 'urgent' }).length, 1);
  assert.equal(filterDocuments(docs, { query: '', tag: 'Confidential' }).length, 0);
  assert.deepEqual(collectAvailableTags(docs), ['Meeting Minutes', 'Urgent']);
  assert.equal(filterDocuments(docs, { query: 'Budi', direction: 'outbound' }).length, 1);
  assert.equal(filterDocuments(docs, { query: 'Budi', direction: 'inbound' }).length, 0);
  assert.equal(filterDocuments(docs, { query: '', securityLevel: 'confidential' }).length, 0);
});
