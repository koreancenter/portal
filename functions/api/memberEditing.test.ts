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

test('member updates enforce group-admin scope and protect privileged and consent fields', async () => {
  const db = createDb();
  const secret = 'synthetic-member-edit-secret';
  const env = { DB: db, SESSION_SECRET: secret, ADMIN_PASSCODE: 'synthetic-admin-password' };
  db.sqlite.prepare(`INSERT INTO member_groups (code, name) VALUES (?, ?), (?, ?)
    ON CONFLICT(code) DO UPDATE SET name = excluded.name`)
    .run('HQ', 'Headquarters', 'SUB', 'Subgroup');

  const insertMember = (id: string, branchCode: string, role = 'member') => {
    db.sqlite.prepare(`INSERT INTO members
      (id, login_id, password_hash, full_name, email, organization, branch_code, branch_name,
       role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
      VALUES (?, ?, 'hash', ?, ?, 'Org', ?, ?, ?, 'active', 'GLOBAL', '2026', '2029', '2026', '2026')`)
      .run(id, id, id, `${id}@example.test`, branchCode, branchCode, role);
  };
  const addMembership = (memberId: string, groupCode: string, groupRole: string) => {
    db.sqlite.prepare('INSERT INTO group_memberships (group_code, member_id, group_role, created_at) VALUES (?, ?, ?, ?)')
      .run(groupCode, memberId, groupRole, '2026');
  };
  const token = (id: string, branchCode: string, role = 'member') => {
    const body = Buffer.from(JSON.stringify({
      id,
      loginId: id === 'admin-root' ? 'kcn-admin' : id,
      fullName: id,
      role,
      branchCode,
      branchName: branchCode,
      sessionVersion: 0,
      exp: Date.now() + 60_000,
    })).toString('base64');
    return `${body}.${createHmac('sha256', secret).update(body).digest('hex')}`;
  };
  const call = (path: string, method: string, actor: string, body?: unknown) => onRequest({
    env,
    request: new Request(`http://localhost${path}`, {
      method,
      headers: { Authorization: `Bearer ${actor}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  });

  insertMember('manager', 'HQ');
  insertMember('target', 'HQ');
  insertMember('outside', 'SUB');
  insertMember('author', 'HQ', 'author');
  addMembership('manager', 'HQ', 'group_admin');
  addMembership('target', 'HQ', 'viewer');
  addMembership('outside', 'SUB', 'viewer');
  addMembership('author', 'HQ', 'author');

  const manager = token('manager', 'HQ');
  const author = token('author', 'HQ', 'author');
  const admin = token('admin-root', 'HQ', 'admin');
  const profileUpdate = {
    fullName: 'Updated Name',
    email: 'updated@example.test',
    phone: '+62 812 1234',
    organization: 'Updated Organization',
    title: 'Coordinator',
  };

  const allowed = await call('/api/members/target', 'PATCH', manager, profileUpdate);
  assert.equal(allowed.status, 200, await allowed.clone().text());
  assert.equal((await allowed.json() as { member: { fullName: string } }).member.fullName, 'Updated Name');

  assert.equal((await call('/api/members/outside', 'PATCH', manager, profileUpdate)).status, 403);
  assert.equal((await call('/api/members/target', 'PATCH', author, profileUpdate)).status, 403);
  assert.equal((await call('/api/members/target', 'PATCH', manager, { ...profileUpdate, role: 'admin' })).status, 403);
  assert.equal((await call('/api/members/target', 'PATCH', manager, { ...profileUpdate, branchCode: 'SUB' })).status, 403);
  assert.equal((await call('/api/members/target', 'PATCH', manager, { ...profileUpdate, consentPipa: false })).status, 403);
  assert.equal((await call('/api/members/target', 'PATCH', manager, { ...profileUpdate, loginId: 'new-login' })).status, 403);

  const adminUpdate = await call('/api/members/outside', 'PATCH', admin, {
    ...profileUpdate,
    role: 'approver',
    branchCode: 'HQ',
  });
  assert.equal(adminUpdate.status, 200, await adminUpdate.clone().text());
  assert.equal((await adminUpdate.json() as { member: { role: string; branchCode: string } }).member.role, 'approver');
  assert.equal(db.sqlite.prepare('SELECT group_code FROM group_memberships WHERE member_id = ?')
    .get('outside')?.group_code, 'HQ');
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM privacy_audit_logs WHERE action = 'member_updated'")
    .get()?.count, 2);
});
