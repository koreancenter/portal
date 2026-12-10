import type { AuthUser, GroupMembership, OfficialDocument } from '../types';

export function canWriteGroup(user: AuthUser, memberships: GroupMembership[], code: string): boolean {
  return user.role === 'admin' || memberships.some((membership) =>
    membership.groupCode === code && (membership.groupRole === 'author' || membership.groupRole === 'group_admin'));
}

export function canMutateDocument(user: AuthUser, memberships: GroupMembership[], doc: OfficialDocument): boolean {
  if (user.role === 'admin') return true;
  const role = memberships.find((membership) => membership.groupCode === doc.branchCode)?.groupRole;
  return role === 'group_admin' || (role === 'author' && doc.createdBy === user.loginId);
}
