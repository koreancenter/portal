import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatRoomMember, Member, MemberGroup } from '../types';
import {
  buildDmKey,
  buildEntityLinkHtml,
  canManageMeetingRooms,
  computeMessageReadStatus,
  extractTrailingSlashQuery,
  groupMembersByBranch,
  parseEntityHref,
} from './messenger';

test('buildDmKey is order-independent', () => {
  assert.equal(buildDmKey('mem-2', 'mem-1'), 'mem-1:mem-2');
  assert.equal(buildDmKey('mem-1', 'mem-2'), 'mem-1:mem-2');
  assert.equal(buildDmKey('admin-root', 'mem-1'), 'admin-root:mem-1');
});

test('computeMessageReadStatus counts unread recipients excluding sender', () => {
  const members: ChatRoomMember[] = [
    { roomId: 'r1', memberId: 'u1', fullName: 'A', branchCode: 'HQ', role: 'owner', lastReadAt: '2026-01-01T10:00:00.000Z', muted: false, joinedAt: '2026-01-01T00:00:00.000Z' },
    { roomId: 'r1', memberId: 'u2', fullName: 'B', branchCode: 'HQ', role: 'member', lastReadAt: '2026-01-01T10:05:00.000Z', muted: false, joinedAt: '2026-01-01T00:00:00.000Z' },
    { roomId: 'r1', memberId: 'u3', fullName: 'C', branchCode: 'JKT', role: 'member', lastReadAt: '2026-01-01T09:00:00.000Z', muted: false, joinedAt: '2026-01-01T00:00:00.000Z' },
  ];

  const status = computeMessageReadStatus(
    { senderId: 'u1', createdAt: '2026-01-01T10:01:00.000Z' },
    members
  );
  assert.deepEqual(status.readByIds, ['u2']);
  assert.equal(status.unreadByCount, 1);
});

test('groupMembersByBranch groups active members in group order and ignores anonymized', () => {
  const groups: MemberGroup[] = [
    { code: 'HQ', name: '서울 본부' },
    { code: 'JKT', name: '자카르타' },
  ];
  const base = {
    email: 'a@b.c',
    phone: '',
    organization: 'KCN',
    title: '',
    role: 'member' as const,
    jurisdiction: 'KR' as const,
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '',
    retentionUntil: '',
    createdAt: '',
    updatedAt: '',
  };
  const members: Member[] = [
    { ...base, id: 'm1', loginId: 'u1', fullName: '홍길동', branchCode: 'HQ', branchName: '서울 본부', status: 'active' },
    { ...base, id: 'm2', loginId: 'u2', fullName: 'Budi', branchCode: 'JKT', branchName: '자카르타', status: 'active' },
    { ...base, id: 'm3', loginId: 'u3', fullName: 'Erased', branchCode: 'HQ', branchName: '서울 본부', status: 'anonymized' },
  ];

  const grouped = groupMembersByBranch(members, groups);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].groupCode, 'HQ');
  assert.equal(grouped[0].members.length, 1);
  assert.equal(grouped[1].groupCode, 'JKT');
});

test('canManageMeetingRooms allows admin, group_admin, and designated messenger managers', () => {
  const memberUser = {
    id: 'm1',
    loginId: 'kcn-hq-001',
    fullName: 'User',
    role: 'member' as const,
    branchCode: 'HQ',
    branchName: 'HQ',
  };
  assert.equal(canManageMeetingRooms(memberUser, [], new Set()), false);
  assert.equal(canManageMeetingRooms(memberUser, [], new Set(['m1'])), true);
  assert.equal(
    canManageMeetingRooms(
      memberUser,
      [{ groupCode: 'HQ', memberId: 'm1', groupRole: 'group_admin', createdAt: '' }],
      new Set()
    ),
    true
  );
});

test('extractTrailingSlashQuery detects slash trigger at start or after whitespace', () => {
  assert.deepEqual(extractTrailingSlashQuery('/'), { query: '', startIndex: 0 });
  assert.deepEqual(extractTrailingSlashQuery('확인 부탁합니다 /공문'), { query: '공문', startIndex: 9 });
  assert.equal(extractTrailingSlashQuery('https://example.com/path'), null);
  assert.equal(extractTrailingSlashQuery('hello world'), null);
});

test('buildEntityLinkHtml and parseEntityHref round-trip internal entity references safely', () => {
  const html = buildEntityLinkHtml({
    kind: 'invoice',
    id: 'inv-123',
    title: 'INV-HQ-2026-0001',
    subtitle: '홍길동',
  });
  assert.ok(html.includes('href="#/entity/invoice/inv-123"'));
  assert.deepEqual(parseEntityHref('#/entity/invoice/inv-123'), {
    kind: 'invoice',
    id: 'inv-123',
  });
  assert.equal(parseEntityHref('javascript:alert(1)'), null);
});
