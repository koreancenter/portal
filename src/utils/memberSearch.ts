import type { Member } from '../types';

export interface MemberSearchOptions {
  query?: string;
  branchCode?: string | 'all';
}

/**
 * Pure real-time member filter supporting multi-term queries across
 * full name, organization, branch code, branch name, login ID, title, and email.
 */
export function filterMembers(members: Member[], options: MemberSearchOptions): Member[] {
  const branch = options.branchCode ?? 'all';
  const rawQuery = (options.query ?? '').trim().toLowerCase();
  const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];

  return members.filter((member) => {
    if (branch !== 'all' && member.branchCode.toUpperCase() !== branch.toUpperCase()) {
      return false;
    }
    if (tokens.length === 0) return true;

    const haystack = [
      member.fullName,
      member.organization,
      member.branchCode,
      member.branchName,
      member.loginId,
      member.title,
      member.email,
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}
