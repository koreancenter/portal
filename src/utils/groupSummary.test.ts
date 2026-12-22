import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDeleteGroup,
  filterGroupsByQuery,
  matchesQuery,
  sortMembershipsByRole,
  summarizeMemberships,
  toggleIdSelection,
  toggleSelectAllIds,
} from './groupSummary';

const entries = [
  { memberId: 'b', groupRole: 'viewer' as const, createdAt: '1' },
  { memberId: 'a', groupRole: 'viewer' as const, createdAt: '1' },
  { memberId: 'c', groupRole: 'group_admin' as const, createdAt: '1' },
  { memberId: 'd', groupRole: 'author' as const, createdAt: '1' },
];

test('summarizeMemberships counts members per group role', () => {
  const summary = summarizeMemberships(entries);
  assert.equal(summary.memberCount, 4);
  assert.deepEqual(summary.roleCounts, { group_admin: 1, approver: 0, author: 1, viewer: 2 });
  assert.equal(summarizeMemberships([]).memberCount, 0);
});

test('filterGroupsByQuery matches code or name case-insensitively', () => {
  const groups = [
    { code: 'DPS', name: 'Bali Branch' },
    { code: 'JKT', name: 'Jakarta' },
  ];
  assert.equal(filterGroupsByQuery(groups, '').length, 2);
  assert.deepEqual(filterGroupsByQuery(groups, 'dps').map((g) => g.code), ['DPS']);
  assert.deepEqual(filterGroupsByQuery(groups, 'jakar').map((g) => g.code), ['JKT']);
  assert.equal(filterGroupsByQuery(groups, 'zzz').length, 0);
});

test('matchesQuery searches any provided field and ignores undefined', () => {
  assert.equal(matchesQuery('', undefined), true);
  assert.equal(matchesQuery('kim', 'Kim Min', undefined), true);
  assert.equal(matchesQuery('kcn-01', 'Kim', 'KCN-01'), true);
  assert.equal(matchesQuery('x', 'Kim', undefined), false);
});

test('sortMembershipsByRole orders by role priority then name', () => {
  const names: Record<string, string> = { a: 'Alice', b: 'Bob', c: 'Carol', d: 'Dan' };
  const sorted = sortMembershipsByRole(entries, (id) => names[id]).map((e) => e.memberId);
  assert.deepEqual(sorted, ['c', 'd', 'a', 'b']);
});

test('canDeleteGroup blocks groups with members and the last remaining group', () => {
  assert.equal(canDeleteGroup(summarizeMemberships([]), 3), true);
  assert.equal(canDeleteGroup(summarizeMemberships(entries), 3), false);
  assert.equal(canDeleteGroup(summarizeMemberships([]), 1), false);
});

test('toggleIdSelection adds, removes, and enforces max cap', () => {
  assert.deepEqual(toggleIdSelection([], 'm1'), ['m1']);
  assert.deepEqual(toggleIdSelection(['m1', 'm2'], 'm1'), ['m2']);
  assert.deepEqual(toggleIdSelection(['m1', 'm2'], 'm3', 2), ['m1', 'm2']);
});

test('toggleSelectAllIds toggles visible subset while preserving hidden selections and cap', () => {
  assert.deepEqual(toggleSelectAllIds(['hidden'], ['v1', 'v2']), ['hidden', 'v1', 'v2']);
  assert.deepEqual(toggleSelectAllIds(['hidden', 'v1', 'v2'], ['v1', 'v2']), ['hidden']);
  assert.deepEqual(toggleSelectAllIds(['hidden'], ['v1', 'v2', 'v3'], 2), ['hidden', 'v1']);
});
