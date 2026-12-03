import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_MEMBERS } from '../data/seedData';
import { filterMembers } from './memberSearch';

test('filterMembers filters by member name case-insensitively', () => {
  const res = filterMembers(SEED_MEMBERS, { query: 'budi' });
  assert.equal(res.length, 1);
  assert.equal(res[0].loginId, 'kcn-jkt-001');

  const kr = filterMembers(SEED_MEMBERS, { query: '김서연' });
  assert.equal(kr.length, 1);
  assert.equal(kr[0].loginId, 'kcn-hq-002');
});

test('filterMembers filters by organization name', () => {
  const res = filterMembers(SEED_MEMBERS, { query: 'Surabaya Hub' });
  assert.equal(res.length, 1);
  assert.equal(res[0].loginId, 'kcn-sub-001');

  const idOrgs = filterMembers(SEED_MEMBERS, { query: 'KCN Indonesia' });
  assert.equal(idOrgs.length, 2);
});

test('filterMembers filters by branch code via query and branch selector', () => {
  const byQuery = filterMembers(SEED_MEMBERS, { query: 'hq' });
  assert.equal(byQuery.length, 2);
  assert.ok(byQuery.every((m) => m.branchCode === 'HQ'));

  const byBranchAndQuery = filterMembers(SEED_MEMBERS, {
    branchCode: 'HQ',
    query: '이현우',
  });
  assert.equal(byBranchAndQuery.length, 1);
  assert.equal(byBranchAndQuery[0].loginId, 'kcn-hq-001');
});

test('filterMembers supports multi-token queries across name, organization, and branch code', () => {
  const res = filterMembers(SEED_MEMBERS, { query: 'JKT Budi Indonesia' });
  assert.equal(res.length, 1);
  assert.equal(res[0].loginId, 'kcn-jkt-001');

  const none = filterMembers(SEED_MEMBERS, { query: 'HQ Budi' });
  assert.equal(none.length, 0);
});
