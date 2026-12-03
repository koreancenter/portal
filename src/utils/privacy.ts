import type { Member } from '../types';

/**
 * Masks email addresses in compliance with Korea PIPA & Indonesia UU PDP data minimization.
 * Example: "minsu.kim@koreancenter.net" -> "mi***@koreancenter.net"
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***${domain}`;
}

/**
 * Masks phone numbers while preserving country prefix and last 2 digits.
 * Example: "+82-10-4821-9034" -> "+82-**-****-**34"
 */
export function maskPhone(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return '—';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  const tail = digits.slice(-2);
  const prefixMatch = trimmed.match(/^\+\d{1,3}/);
  const prefix = prefixMatch ? `${prefixMatch[0]}-` : '';
  return `${prefix}****-**${tail}`;
}

/**
 * Masks personal names lightly for restricted list views while remaining identifiable.
 * Example: "김민수" -> "김*수", "Budi Santoso" -> "Bu** Sa*****"
 */
export function maskName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '—';
  if (trimmed.includes(' ')) {
    return trimmed
      .split(/\s+/)
      .map((part) => (part.length <= 2 ? `${part[0]}*` : `${part.slice(0, 2)}${'*'.repeat(Math.min(4, part.length - 2))}`))
      .join(' ');
  }
  if (trimmed.length === 2) return `${trimmed[0]}*`;
  if (trimmed.length >= 3) return `${trimmed[0]}${'*'.repeat(trimmed.length - 2)}${trimmed[trimmed.length - 1]}`;
  return '*';
}

export interface PrivacyComplianceStatus {
  compliant: boolean;
  missingFlags: string[];
}

/**
 * Verifies consent coverage under Korea PIPA (개인정보보호법) and Indonesia UU PDP No. 27/2022,
 * including cross-border KR <-> ID transfer consent.
 */
export function evaluateMemberPrivacyCompliance(member: Pick<Member, 'jurisdiction' | 'consentPipa' | 'consentUuPdp' | 'consentCrossBorder'>): PrivacyComplianceStatus {
  const missingFlags: string[] = [];
  if ((member.jurisdiction === 'KR' || member.jurisdiction === 'GLOBAL') && !member.consentPipa) {
    missingFlags.push('KR_PIPA');
  }
  if ((member.jurisdiction === 'ID' || member.jurisdiction === 'GLOBAL') && !member.consentUuPdp) {
    missingFlags.push('ID_UU_PDP');
  }
  if (!member.consentCrossBorder) {
    missingFlags.push('CROSS_BORDER_KR_ID');
  }
  return {
    compliant: missingFlags.length === 0,
    missingFlags,
  };
}

/**
 * Applies Right-to-Erasure / Anonymization (PIPA Art. 36 / UU PDP Art. 8) while keeping
 * referential integrity for official document audit logs.
 */
export function anonymizeMemberRecord(member: Member, nowIso: string): Member {
  return {
    ...member,
    fullName: `Anonymized Member (${member.id.slice(-4)})`,
    email: `erased-${member.id.slice(-6)}@anonymized.local`,
    phone: '',
    title: '—',
    status: 'anonymized',
    updatedAt: nowIso,
  };
}

/**
 * Generates a standardized admin-issued Login ID for a member.
 */
export function generateMemberLoginId(branchCode: string, existingLoginIds: string[]): string {
  const code = (branchCode || 'hq').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || 'hq';
  const pattern = new RegExp(`^kcn-${code}-(\\d{3,})$`);
  let maxSeq = 0;
  for (const id of existingLoginIds) {
    const m = pattern.exec(id.toLowerCase());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `kcn-${code}-${String(maxSeq + 1).padStart(3, '0')}`;
}
