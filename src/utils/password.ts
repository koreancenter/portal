import { escapeHtml } from './officialPdf';

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const PASSWORD_RESET_TTL_MINUTES = 15;

export type PasswordValidationError = 'min_length' | 'max_length' | 'same_as_current';

export function validateNewPassword(
  newPassword: string,
  currentPassword?: string
): { ok: true } | { ok: false; code: PasswordValidationError } {
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, code: 'min_length' };
  }
  if (newPassword.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, code: 'max_length' };
  }
  if (typeof currentPassword === 'string' && currentPassword.length > 0 && newPassword === currentPassword) {
    return { ok: false, code: 'same_as_current' };
  }
  return { ok: true };
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  checks: {
    minLength: boolean;
    hasLetter: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= MIN_PASSWORD_LENGTH,
    hasLetter: /[A-Za-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password),
  };
  let score = 0;
  if (checks.minLength) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasNumber) score += 1;
  if (checks.hasSymbol || password.length >= 12) score += 1;
  return {
    score: Math.min(4, score) as 0 | 1 | 2 | 3 | 4,
    checks,
  };
}

export interface PasswordResetEmailInput {
  fullName: string;
  loginId: string;
  resetUrl: string;
  resetToken: string;
  expiresMinutes: number;
}

/**
 * Builds an HTML-escaped password reset email for KCN Membership Portal.
 */
export function buildPasswordResetEmailHtml(input: PasswordResetEmailInput): string {
  const safeName = escapeHtml(input.fullName);
  const safeLoginId = escapeHtml(input.loginId);
  const safeToken = escapeHtml(input.resetToken);
  const safeMinutes = Math.max(1, Math.floor(input.expiresMinutes));
  const safeResetUrl = /^https?:\/\//i.test(input.resetUrl) ? escapeHtml(input.resetUrl) : '';

  return [
    '<!doctype html>',
    '<html lang="ko">',
    '<body style="margin:0;padding:24px;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;color:#111827;">',
    '  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d1d5db;border-radius:8px;overflow:hidden;">',
    '    <div style="background:#141922;color:#f8fafc;padding:20px 24px;">',
    '      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#94a3b8;">KCN MEMBERSHIP PORTAL · SECURITY</div>',
    '      <h1 style="margin:6px 0 0;font-size:18px;line-height:1.4;font-weight:700;">비밀번호 재설정 안내 / Password Reset</h1>',
    '    </div>',
    '    <div style="padding:24px;font-size:14px;line-height:1.65;">',
    `      <p style="margin:0 0 14px;"><strong>${safeName}</strong> (<span style="font-family:monospace;">${safeLoginId}</span>)님, 안녕하십니까.</p>`,
    `      <p style="margin:0 0 16px;">포털 계정의 비밀번호 재설정이 요청되었습니다. 아래 버튼을 클릭하거나 재설정 코드를 포털 화면에 입력해 새 비밀번호를 설정해 주세요. 이 요청은 <strong>${safeMinutes}분</strong> 동안 유효하며 1회만 사용할 수 있습니다.</p>`,
    safeResetUrl
      ? `      <div style="margin:20px 0;">
        <a href="${safeResetUrl}" style="display:inline-block;background:#141922;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:6px;font-size:14px;">새 비밀번호 설정하기</a>
      </div>`
      : '',
    '      <div style="margin:16px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">',
    '        <div style="font-size:12px;color:#475569;margin-bottom:6px;">비밀번호 재설정 코드 (Reset Code)</div>',
    `        <div style="font-family:monospace;font-size:13px;font-weight:700;word-break:break-all;color:#0f172a;">${safeToken}</div>`,
    '      </div>',
    '      <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">본인이 요청하지 않으셨다면 이 메일을 무시해 주세요. 기존 비밀번호는 그대로 안전하게 유지됩니다.</p>',
    '    </div>',
    '  </div>',
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}
