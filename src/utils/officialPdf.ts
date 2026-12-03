import type { DispatchRecord } from '../types';

export const MAX_OFFICIAL_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_OFFICIAL_PDF_BASE64_LENGTH = Math.ceil((MAX_OFFICIAL_PDF_BYTES * 4) / 3) + 64;

/**
 * Sanitizes a single path segment for safe R2 object keys and download filenames.
 */
export function sanitizePdfPathSegment(value: string, fallback: string): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Builds the canonical immutable R2 archival key:
 *   official-pdfs/{doc.id}/{doc.docNumber}.pdf
 */
export function buildOfficialPdfKey(docId: string, docNumber: string): string {
  const safeId = sanitizePdfPathSegment(docId, 'doc');
  const safeNum = sanitizePdfPathSegment(docNumber, 'official-document');
  return `official-pdfs/${safeId}/${safeNum}.pdf`;
}

/**
 * Validates that a decoded byte buffer begins with the PDF magic header (%PDF-).
 */
export function isValidPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/**
 * Validates a 64-character lowercase/uppercase hex SHA-256 digest string.
 */
export function isValidSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value.trim());
}

/**
 * Extracts archived official PDF metadata from a document's dispatches or explicit fields.
 */
export function extractOfficialPdfArchive(
  dispatches?: DispatchRecord[],
  explicitKey?: string,
  explicitSha256?: string
): { officialPdfKey?: string; officialPdfSha256?: string } {
  const keyFromExplicit = explicitKey?.trim() || undefined;
  const shaFromExplicit = explicitSha256?.trim() || undefined;
  if (keyFromExplicit && shaFromExplicit) {
    return { officialPdfKey: keyFromExplicit, officialPdfSha256: shaFromExplicit };
  }
  if (Array.isArray(dispatches)) {
    const match = dispatches.find((d) => typeof d.pdfKey === 'string' && d.pdfKey.trim().length > 0);
    if (match) {
      return {
        officialPdfKey: keyFromExplicit || match.pdfKey?.trim(),
        officialPdfSha256: shaFromExplicit || match.pdfSha256?.trim(),
      };
    }
  }
  return { officialPdfKey: keyFromExplicit, officialPdfSha256: shaFromExplicit };
}

/**
 * Escapes HTML special characters for safe interpolation inside transmittal emails.
 */
export function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface OfficialTransmittalEmailInput {
  docNumber: string;
  title: string;
  senderOrg: string;
  senderName: string;
  recipientOrg: string;
  recipientName: string;
  issuedAt: string;
  verificationUrl?: string;
  pdfSha256?: string;
}

/**
 * Builds a clean Korean/English official transmittal notice HTML email body.
 * All dynamic fields are strictly HTML-escaped.
 */
export function buildOfficialTransmittalEmailHtml(input: OfficialTransmittalEmailInput): string {
  const safeDocNumber = escapeHtml(input.docNumber);
  const safeTitle = escapeHtml(input.title);
  const safeSenderOrg = escapeHtml(input.senderOrg);
  const safeSenderName = escapeHtml(input.senderName);
  const safeRecipient = escapeHtml(
    input.recipientName ? `${input.recipientOrg} (${input.recipientName})` : input.recipientOrg
  );
  const safeIssuedDate = escapeHtml((input.issuedAt || '').slice(0, 10));
  const safeSha256 = input.pdfSha256 ? escapeHtml(input.pdfSha256) : '';
  const safeVerifyUrl =
    input.verificationUrl && /^https?:\/\//i.test(input.verificationUrl)
      ? escapeHtml(input.verificationUrl)
      : '';

  return [
    '<!doctype html>',
    '<html lang="ko">',
    '<body style="margin:0;padding:24px;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;color:#111827;">',
    '  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d1d5db;border-radius:8px;overflow:hidden;">',
    '    <div style="background:#141922;color:#f8fafc;padding:20px 24px;">',
    '      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#94a3b8;">KCN OFFICIAL DOCUMENT TRANSMITTAL</div>',
    `      <h1 style="margin:6px 0 0;font-size:18px;line-height:1.4;font-weight:700;">${safeTitle}</h1>`,
    '    </div>',
    '    <div style="padding:24px;font-size:14px;line-height:1.6;">',
    '      <p style="margin:0 0 16px;">안녕하십니까. 전자결재가 완료된 공식 공문 원본 PDF를 첨부하여 발송드립니다.<br/>',
    '      <span style="color:#4b5563;font-size:13px;">Please find attached the electronically approved official document PDF.</span></p>',
    '      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">',
    `        <tr><td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;width:120px;">문서번호</td><td style="padding:8px 10px;border:1px solid #e5e7eb;font-family:monospace;">${safeDocNumber}</td></tr>`,
    `        <tr><td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;">발신 기관</td><td style="padding:8px 10px;border:1px solid #e5e7eb;">${safeSenderOrg} (${safeSenderName})</td></tr>`,
    `        <tr><td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;">수신 처</td><td style="padding:8px 10px;border:1px solid #e5e7eb;">${safeRecipient}</td></tr>`,
    `        <tr><td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;">시행 일자</td><td style="padding:8px 10px;border:1px solid #e5e7eb;font-family:monospace;">${safeIssuedDate}</td></tr>`,
    safeSha256
      ? `        <tr><td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;">SHA-256</td><td style="padding:8px 10px;border:1px solid #e5e7eb;font-family:monospace;font-size:11px;word-break:break-all;">${safeSha256}</td></tr>`
      : '',
    '      </table>',
    safeVerifyUrl
      ? `      <div style="margin:20px 0;padding:14px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;">
        <div style="font-size:13px;font-weight:700;color:#166534;margin-bottom:6px;">원본 진위확인 링크 (QR / Official Verification)</div>
        <a href="${safeVerifyUrl}" style="color:#15803d;font-family:monospace;font-size:12px;word-break:break-all;">${safeVerifyUrl}</a>
      </div>`
      : '',
    '      <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">본 메일은 한국센터글로벌네트워크(portal.koreancenter.net) 공식 전자결재 시스템에서 발송되었습니다.</p>',
    '    </div>',
    '  </div>',
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}
