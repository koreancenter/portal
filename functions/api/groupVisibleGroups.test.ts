import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { onRequest } from './[[path]]';

function createDb() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of [
    '0001_init.sql',
    '0002_document_versions.sql',
    '0003_document_tags.sql',
    '0004_archived_status.sql',
    '0005_member_groups_and_author_role.sql',
    '0006_password_reset_tokens.sql',
    '0007_design_library.sql',
    '0008_session_revocation.sql',
    '0009_temporary_password_rotation.sql',
    '0010_document_languages.sql',
    '0011_document_review_and_access.sql',
    '0012_announcements.sql',
    '0013_group_roles_and_visibility.sql',
    '0014_attachment_ownership.sql',
    '0015_group_scoped_design_library.sql',
    '0017_group_visible_groups.sql',
  ]) {
    sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'));
  }
  return {
    sqlite,
    prepare(query: string) {
      let params: SQLInputValue[] = [];
      const statement = {
        bind(...values: unknown[]) {
          params = values as SQLInputValue[];
          return statement;
        },
        async first<T>() {
          return (sqlite.prepare(query).get(...params) ?? null) as T | null;
        },
        async all<T>() {
          return { results: sqlite.prepare(query).all(...params) as T[] };
        },
        async run() {
          const result = sqlite.prepare(query).run(...params);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
      return statement;
    },
    async batch(statements: { run: () => Promise<{ success: boolean; meta?: { changes?: number } }> }[]) {
      return Promise.all(statements.map((statement) => statement.run()));
    },
  };
}

test('selected_groups visibility exposes own group plus selected target groups only', async () => {
  const db = createDb();
  const secret = 'synthetic-group-visibility-secret';
  const env = { DB: db, SESSION_SECRET: secret, ADMIN_PASSCODE: 'synthetic-admin-password' };

  const token = (id: string, branchCode: string, role = 'member') => {
    const body = Buffer.from(
      JSON.stringify({
        id,
        loginId: id === 'admin-root' ? 'kcn-admin' : id,
        fullName: id,
        role,
        branchCode,
        branchName: branchCode,
        sessionVersion: 0,
        exp: Date.now() + 60_000,
      })
    ).toString('base64');
    return `${body}.${createHmac('sha256', secret).update(body).digest('hex')}`;
  };

  const call = (path: string, method: string, actor: string, body?: unknown) =>
    onRequest({
      env,
      request: new Request(`http://localhost${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${actor}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    });

  db.sqlite
    .prepare(
      `INSERT INTO member_groups (code, name) VALUES ('HQ', 'HQ'), ('GRPA', 'Group A'), ('GRPB', 'Group B'), ('GRPC', 'Group C')
       ON CONFLICT(code) DO UPDATE SET name = excluded.name`
    )
    .run();

  const insertMember = (id: string, branchCode: string) => {
    db.sqlite
      .prepare(
        `INSERT INTO members
         (id, login_id, password_hash, full_name, email, organization, branch_code, branch_name,
          role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
         VALUES (?, ?, 'hash', ?, ?, 'Org', ?, ?, 'member', 'active', 'GLOBAL', '2026', '2029', '2026', '2026')`
      )
      .run(id, id, id, `${id}@example.test`, branchCode, branchCode);
    db.sqlite
      .prepare('INSERT INTO group_memberships (group_code, member_id, group_role, created_at) VALUES (?, ?, ?, ?)')
      .run(branchCode, id, 'viewer', '2026');
  };

  insertMember('member-a', 'GRPA');
  insertMember('member-b', 'GRPB');
  insertMember('member-c', 'GRPC');

  const adminToken = token('admin-root', 'HQ', 'admin');

  // Create a new group configured to see its own members + GRPB
  const createRes = await call('/api/groups', 'POST', adminToken, {
    code: 'GRPX',
    name: 'Group X',
    visibilityMode: 'selected_groups',
    visibleMemberIds: [],
    visibleGroupCodes: ['GRPB'],
  });
  assert.equal(createRes.status, 201);
  insertMember('member-x', 'GRPX');

  // Verify GET /api/groups/GRPX returns the persisted mode and visibleGroupCodes
  const settingsRes = await call('/api/groups/GRPX', 'GET', adminToken);
  assert.equal(settingsRes.status, 200);
  const settingsData = (await settingsRes.json()) as {
    group: { visibilityMode: string; visibleGroupCodes: string[] };
  };
  assert.equal(settingsData.group.visibilityMode, 'selected_groups');
  assert.deepEqual(settingsData.group.visibleGroupCodes, ['GRPB']);

  // member-x should see member-x (own group) and member-b (selected group GRPB), but NOT member-a or member-c
  const visibleRes = await call('/api/members', 'GET', token('member-x', 'GRPX'));
  assert.equal(visibleRes.status, 200);
  const visibleData = (await visibleRes.json()) as { members: Array<{ id: string }> };
  assert.deepEqual(
    visibleData.members.map((m) => m.id).sort(),
    ['member-b', 'member-x']
  );

  // Reject nonexistent target group code
  const invalidRes = await call('/api/groups', 'POST', adminToken, {
    code: 'GRPX',
    name: 'Group X',
    visibilityMode: 'selected_groups',
    visibleGroupCodes: ['NOPE'],
  });
  assert.equal(invalidRes.status, 400);

  // Deleting target group cascades out of group_visible_groups
  db.sqlite.prepare('DELETE FROM group_memberships WHERE group_code = ?').run('GRPB');
  db.sqlite.prepare('DELETE FROM member_groups WHERE code = ?').run('GRPB');
  const remaining = db.sqlite
    .prepare('SELECT COUNT(*) AS count FROM group_visible_groups WHERE group_code = ?')
    .get('GRPX') as { count: number };
  assert.equal(remaining.count, 0);
});
