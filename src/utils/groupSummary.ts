import type { GroupMembership, GroupRole, GroupVisibilityMode, MemberGroup } from '../types';

export type GroupMemberEntry = Omit<GroupMembership, 'groupCode'>;

export const GROUP_ROLES: readonly GroupRole[] = ['group_admin', 'approver', 'author', 'viewer'];

export type RoleCounts = Record<GroupRole, number>;

export interface GroupSummary {
  memberCount: number;
  roleCounts: RoleCounts;
}

export function emptyRoleCounts(): RoleCounts {
  return { group_admin: 0, approver: 0, author: 0, viewer: 0 };
}

export function summarizeMemberships(entries: readonly GroupMemberEntry[]): GroupSummary {
  const roleCounts = emptyRoleCounts();
  for (const entry of entries) {
    if (entry.groupRole in roleCounts) roleCounts[entry.groupRole] += 1;
  }
  return { memberCount: entries.length, roleCounts };
}

/** Case-insensitive match on group code or name; empty query matches everything. */
export function filterGroupsByQuery<T extends MemberGroup>(groups: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...groups];
  return groups.filter(
    (group) => group.code.toLowerCase().includes(q) || group.name.toLowerCase().includes(q)
  );
}

/** Case-insensitive match on any caller-provided searchable text. */
export function matchesQuery(query: string, ...fields: Array<string | undefined>): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((field) => (field ?? '').toLowerCase().includes(q));
}

const ROLE_ORDER: Record<GroupRole, number> = { group_admin: 0, approver: 1, author: 2, viewer: 3 };

/** Sorts memberships by role priority then by display name. */
export function sortMembershipsByRole<T extends GroupMemberEntry>(
  entries: readonly T[],
  nameOf: (memberId: string) => string
): T[] {
  return [...entries].sort(
    (a, b) =>
      ROLE_ORDER[a.groupRole] - ROLE_ORDER[b.groupRole] ||
      nameOf(a.memberId).localeCompare(nameOf(b.memberId))
  );
}

export function canDeleteGroup(summary: GroupSummary | undefined, totalGroups: number): boolean {
  return totalGroups > 1 && (summary?.memberCount ?? 0) === 0;
}

export const VISIBILITY_MODES: readonly GroupVisibilityMode[] = [
  'own_group',
  'all',
  'custom',
  'selected_groups',
];
