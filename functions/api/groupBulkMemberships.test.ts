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

test('bulk group membership endpoint supports atomic add, role update, remove, audit logging, and strict guardrails', async () => {
  const db = createDb();
  const secret = 'synthetic-bulk-membership-secret';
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

  // Seed users & groups directly in SQLite
  const now = '2026-12-22T00:00:00Z';
  db.sqlite
    .prepare("INSERT OR IGNORE INTO member_groups (code, name, visibility_mode) VALUES ('HQ', 'HQ', 'own_group'), ('DPS', 'Bali', 'own_group')")
    .run();

  const insertMember = db.sqlite.prepare(
    `INSERT INTO members (id, login_id, password_hash, full_name, email, phone, organization, branch_code, branch_name, title, role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
     VALUES (?, ?, 'hash', ?, ?, '', 'KCN', ?, ?, '', ?, ?, 'GLOBAL', ?, '2029-12-22T00:00:00Z', ?, ?)`
  );
  insertMember.run('admin-root', 'kcn-admin', 'Root Admin', 'admin@example.test', 'HQ', 'HQ', 'admin', 'active', now, now, now);
  insertMember.run('gadmin-1', 'gadmin-1', 'Group Admin', 'ga@example.test', 'DPS', 'Bali', 'member', 'active', now, now, now);
  insertMember.run('gadmin-2', 'gadmin-2', 'Other Group Admin', 'ga2@example.test', 'DPS', 'Bali', 'member', 'active', now, now, now);
  insertMember.run('m1', 'm1', 'Member 1', 'm1@example.test', 'HQ', 'HQ', 'member', 'active', now, now, now);
  insertMember.run('m2', 'm2', 'Member 2', 'm2@example.test', 'HQ', 'HQ', 'member', 'active', now, now, now);
  insertMember.run('m-suspended', 'm-suspended', 'Suspended', 'ms@example.test', 'HQ', 'HQ', 'member', 'suspended', now, now, now);

  db.sqlite
    .prepare("INSERT INTO group_memberships (group_code, member_id, group_role, created_at) VALUES ('DPS', 'gadmin-1', 'group_admin', ?), ('DPS', 'gadmin-2', 'group_admin', ?)")
    .run(now, now);

  const superAdminToken = token('admin-root', 'HQ', 'admin');
  const groupAdminToken = token('gadmin-1', 'DPS', 'member');
  const regularToken = token('m1', 'HQ', 'member');

  // Non-admin member cannot call bulk endpoint
  const forbidden = await call('/api/groups/DPS/members/bulk', 'POST', regularToken, {
    action: 'set_role',
    memberIds: ['m2'],
    groupRole: 'viewer',
  });
  assert.equal(forbidden.status, 403);

  // Group admin can bulk-add active regular members
  const addRes = await call('/api/groups/DPS/members/bulk', 'POST', groupAdminToken, {
    action: 'set_role',
    memberIds: ['m1', 'm2'],
    groupRole: 'viewer',
  });
  assert.equal(addRes.status, 200);
  const addJson = (await addRes.json()) as {
    ok: boolean;
    updatedCount: number;
    members: { memberId: string; groupRole: string }[];
  };
  assert.equal(addJson.ok, true);
  assert.equal(addJson.updatedCount, 2);
  assert.equal(addJson.members.find((m) => m.memberId === 'm1')?.groupRole, 'viewer');
  assert.equal(addJson.members.find((m) => m.memberId === 'm2')?.groupRole, 'viewer');

  // Strict all-or-nothing: group admin including another group_admin fails 403 with zero mutations
  const mixedProtected = await call('/api/groups/DPS/members/bulk', 'POST', groupAdminToken, {
    action: 'set_role',
    memberIds: ['m1', 'gadmin-2'],
    groupRole: 'author',
  });
  assert.equal(mixedProtected.status, 403);
  const m1RoleAfterFail = db.sqlite
    .prepare("SELECT group_role FROM group_memberships WHERE group_code = 'DPS' AND member_id = 'm1'")
    .get() as { group_role: string };
  assert.equal(m1RoleAfterFail.group_role, 'viewer');

  // Strict all-or-nothing: group admin cannot assign group_admin role
  const escalateFail = await call('/api/groups/DPS/members/bulk', 'POST', groupAdminToken, {
    action: 'set_role',
    memberIds: ['m1'],
    groupRole: 'group_admin',
  });
  assert.equal(escalateFail.status, 403);

  // Strict all-or-nothing: inactive member in set_role batch fails 404 with zero mutations
  const inactiveFail = await call('/api/groups/DPS/members/bulk', 'POST', superAdminToken, {
    action: 'set_role',
    memberIds: ['m1', 'm-suspended'],
    groupRole: 'author',
  });
  assert.equal(inactiveFail.status, 404);
  const m1RoleAfterInactive = db.sqlite
    .prepare("SELECT group_role FROM group_memberships WHERE group_code = 'DPS' AND member_id = 'm1'")
    .get() as { group_role: string };
  assert.equal(m1RoleAfterInactive.group_role, 'viewer');

  // Validation: rejects empty, duplicates, and > 200 items
  assert.equal(
    (await call('/api/groups/DPS/members/bulk', 'POST', superAdminToken, { action: 'remove', memberIds: [] })).status,
    400
  );
  assert.equal(
    (
      await call('/api/groups/DPS/members/bulk', 'POST', superAdminToken, {
        action: 'remove',
        memberIds: ['m1', 'm1'],
      })
    ).status,
    400
  );
  assert.equal(
    (
      await call('/api/groups/DPS/members/bulk', 'POST', superAdminToken, {
        action: 'remove',
        memberIds: Array.from({ length: 201 }, (_, i) => `id-${i}`),
      })
    ).status,
    400
  );

  // Bulk role update succeeds and writes audit log
  const promoteRes = await call('/api/groups/DPS/members/bulk', 'POST', groupAdminToken, {
    action: 'set_role',
    memberIds: ['m1', 'm2'],
    groupRole: 'author',
  });
  assert.equal(promoteRes.status, 200);
  const promoteJson = (await promoteRes.json()) as {
    updatedCount: number;
    members: { memberId: string; groupRole: string }[];
  };
  assert.equal(promoteJson.updatedCount, 2);
  assert.equal(promoteJson.members.find((m) => m.memberId === 'm1')?.groupRole, 'author');
  assert.equal(promoteJson.members.find((m) => m.memberId === 'm2')?.groupRole, 'author');

  // Bulk remove succeeds and returns refreshed roster
  const removeRes = await call('/api/groups/DPS/members/bulk', 'POST', groupAdminToken, {
    action: 'remove',
    memberIds: ['m1', 'm2'],
  });
  assert.equal(removeRes.status, 200);
  const removeJson = (await removeRes.json()) as {
    updatedCount: number;
    members: { memberId: string; groupRole: string }[];
  };
  assert.equal(removeJson.updatedCount, 2);
  assert.equal(removeJson.members.some((m) => m.memberId === 'm1' || m.memberId === 'm2'), false);

  // Audit entries recorded for all 3 successful bulk calls
  const audits = db.sqlite
    .prepare("SELECT detail FROM privacy_audit_logs WHERE action = 'group_updated' AND target_id = 'DPS'")
    .all() as { detail: string }[];
  assert.equal(audits.length, 3);
  assert.ok(audits.some((a) => a.detail.includes('Bulk assigned 2 member(s)') && a.detail.includes('author')));
  assert.ok(audits.some((a) => a.detail.includes('Bulk removed 2 member(s)')));
});
