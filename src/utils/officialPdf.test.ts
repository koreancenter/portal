import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfficialPdfKey,
  buildOfficialTransmittalEmailHtml,
  escapeHtml,
  extractOfficialPdfArchive,
  isValidPdfBytes,
  isValidSha256Hex,
  sanitizePdfPathSegment,
} from './officialPdf';
import type { DispatchRecord } from '../types';

test('buildOfficialPdfKey sanitizes traversal sequences and builds canonical R2 path', () => {
  assert.equal(
    buildOfficialPdfKey('doc-2026-0001', 'KCN-HQ-2026-0001'),
    'official-pdfs/doc-2026-0001/KCN-HQ-2026-0001.pdf'
  );
  assert.equal(
    sanitizePdfPathSegment('../../etc/passwd', 'fallback'),
    'etc_passwd'
  );
  assert.equal(
    buildOfficialPdfKey('../bad/id', 'KCN/../../01'),
    'official-pdfs/bad_id/KCN_01.pdf'
  );
});

test('isValidPdfBytes and isValidSha256Hex validate binary headers and digests strictly', () => {
  const validPdf = new TextEncoder().encode('%PDF-1.7\n%sample');
  const fakeExe = new TextEncoder().encode('MZ\x90\x00fake');
  assert.equal(isValidPdfBytes(validPdf), true);
  assert.equal(isValidPdfBytes(fakeExe), false);
  assert.equal(isValidPdfBytes(new Uint8Array([0x25, 0x50])), false);

  assert.equal(isValidSha256Hex('a'.repeat(64)), true);
  assert.equal(isValidSha256Hex('0123456789abcdef'.repeat(4)), true);
  assert.equal(isValidSha256Hex('not-a-hash'), false);
  assert.equal(isValidSha256Hex('g'.repeat(64)), false);
});

test('extractOfficialPdfArchive extracts archived key and SHA-256 from dispatches or explicit fields', () => {
  const dispatches: DispatchRecord[] = [
    {
      id: 'disp-1',
      channel: 'email',
      target: 'partner@koreancenter.net',
      dispatchedBy: 'kcn-admin',
      dispatchedAt: '2026-12-02T01:00:00Z',
      pdfKey: 'official-pdfs/doc-1/KCN-HQ-2026-0001.pdf',
      pdfSha256: 'b'.repeat(64),
      pdfFileName: 'KCN-HQ-2026-0001.pdf',
      deliveryMode: 'simulated',
      status: 'delivered (simulated)',
    },
  ];

  assert.deepEqual(extractOfficialPdfArchive(dispatches), {
    officialPdfKey: 'official-pdfs/doc-1/KCN-HQ-2026-0001.pdf',
    officialPdfSha256: 'b'.repeat(64),
  });
  assert.deepEqual(extractOfficialPdfArchive([]), {
    officialPdfKey: undefined,
    officialPdfSha256: undefined,
  });
});

test('buildOfficialTransmittalEmailHtml escapes untrusted input and validates verification URL scheme', () => {
  assert.equal(escapeHtml('<script>"alert&1"</script>'), '&lt;script&gt;&quot;alert&amp;1&quot;&lt;/script&gt;');

  const html = buildOfficialTransmittalEmailHtml({
    docNumber: 'KCN-HQ-2026-0009',
    title: '<b>정기총회</b> 통지',
    senderOrg: '한국센터글로벌네트워크',
    senderName: '관리자',
    recipientOrg: 'KCN Jakarta',
    recipientName: 'Budi',
    issuedAt: '2026-12-02T07:00:00Z',
    verificationUrl: 'https://portal.koreancenter.net/#/share/abc123',
    pdfSha256: 'c'.repeat(64),
  });

  assert.ok(html.includes('&lt;b&gt;정기총회&lt;/b&gt; 통지'));
  assert.ok(!html.includes('<b>정기총회</b>'));
  assert.ok(html.includes('https://portal.koreancenter.net/#/share/abc123'));
  assert.ok(html.includes('c'.repeat(64)));

  const unsafeUrlHtml = buildOfficialTransmittalEmailHtml({
    docNumber: 'KCN-HQ-2026-0010',
    title: '테스트',
    senderOrg: 'KCN',
    senderName: 'Admin',
    recipientOrg: 'Org',
    recipientName: 'User',
    issuedAt: '2026-12-02',
    verificationUrl: 'javascript:alert(1)',
  });
  assert.ok(!unsafeUrlHtml.includes('javascript:alert(1)'));
});
