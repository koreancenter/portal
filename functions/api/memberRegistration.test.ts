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

test('member registration is separated from account issuance and email dispatch still works', async () => {
  const db = createDb();
  const secret = 'synthetic-member-reg-secret';
  const env = { DB: db, SESSION_SECRET: secret, ADMIN_PASSCODE: 'synthetic-admin-password' };
  db.sqlite
    .prepare(
      `INSERT INTO member_groups (code, name) VALUES (?, ?)
       ON CONFLICT(code) DO UPDATE SET name = excluded.name`
    )
    .run('HQ', 'Headquarters');

  const adminBody = Buffer.from(
    JSON.stringify({
      id: 'admin-root',
      loginId: 'kcn-admin',
      fullName: 'Admin',
      role: 'admin',
      branchCode: 'HQ',
      branchName: 'Headquarters',
      sessionVersion: 0,
      exp: Date.now() + 60_000,
    })
  ).toString('base64');
  const adminToken = `${adminBody}.${createHmac('sha256', secret).update(adminBody).digest('hex')}`;

  const call = (path: string, method: string, body?: unknown, auth = adminToken) =>
    onRequest({
      env,
      request: new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    });

  // 1. Register member without issuing a portal account
  const createRes = await call('/api/members', 'POST', {
    fullName: 'No Account Member',
    email: 'noaccount@example.test',
    phone: '+62-812-1111-2222',
    organization: 'Partner Org',
    branchCode: 'HQ',
    branchName: 'Headquarters',
    title: 'Staff',
    role: 'member',
    jurisdiction: 'GLOBAL',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    issueAccount: false,
  });
  assert.equal(createRes.status, 201);
  const createdData = (await createRes.json()) as {
    member: { id: string; loginId: string; email: string; hasAccount?: boolean };
    issuedCredentials: { loginId: string; temporaryPassword: string } | null;
  };
  assert.equal(createdData.member.hasAccount, false);
  assert.equal(createdData.issuedCredentials, null);

  const memberRow = db.sqlite
    .prepare('SELECT password_hash, must_change_password FROM members WHERE id = ?')
    .get(createdData.member.id) as { password_hash: string; must_change_password: number };
  assert.equal(memberRow.password_hash, '');
  assert.equal(memberRow.must_change_password, 0);

  // 2. Unissued member cannot log in
  const loginFail = await call(
    '/api/auth/login',
    'POST',
    { loginId: createdData.member.loginId, password: 'AttemptedPassword1!' },
    ''
  );
  assert.equal(loginFail.status, 401);

  // 3. Forgot-password does not create a reset token for an unissued member
  const forgotRes = await call(
    '/api/auth/forgot-password',
    'POST',
    { loginId: createdData.member.loginId, email: createdData.member.email },
    ''
  );
  assert.equal(forgotRes.status, 200);
  const tokenCount = db.sqlite
    .prepare('SELECT COUNT(*) AS count FROM password_reset_tokens WHERE member_id = ?')
    .get(createdData.member.id) as { count: number };
  assert.equal(tokenCount.count, 0);

  // 4. Reset-password rejects unissued member
  const resetFail = await call(`/api/members/${createdData.member.id}/reset-password`, 'POST');
  assert.equal(resetFail.status, 400);

  // 5. Email dispatch still works for a registered-only member's email address
  const docId = 'doc-email-test';
  db.sqlite
    .prepare(
      `INSERT INTO official_documents (
        id, doc_number, branch_code, direction, category, title,
        sender_name, sender_org, recipient_name, recipient_org, recipient_email,
        recipient_member_ids_json, cc_line, body_html, security_level, status,
        design_json, approval_steps_json, attachments_json, dispatches_json,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'outbound', 'general', 'Test Notice', 'Admin', 'HQ', 'No Account Member', 'Partner Org', ?, ?, '', '<p>Hello</p>', 'internal', 'approved', '{}', '[]', '[]', '[]', 'kcn-admin', '2026-01-01', '2026-01-01')`
    )
    .run(docId, 'KCN-2026-999', 'HQ', createdData.member.email, JSON.stringify([createdData.member.id]));

  const dispatchRes = await call(`/api/documents/${docId}/dispatch`, 'POST', {
    channel: 'email',
    target: createdData.member.email,
  });
  assert.equal(dispatchRes.status, 200);
  const dispatchData = (await dispatchRes.json()) as {
    deliveryMode: string;
    dispatch: { channel: string; target: string; status: string };
  };
  assert.equal(dispatchData.dispatch.channel, 'email');
  assert.equal(dispatchData.dispatch.target, createdData.member.email);
  assert.equal(dispatchData.deliveryMode, 'simulated');

  // 6. Issue portal account later
  const issueRes = await call(`/api/members/${createdData.member.id}/issue-account`, 'POST');
  assert.equal(issueRes.status, 200);
  const issuedData = (await issueRes.json()) as {
    member: { hasAccount?: boolean };
    issuedCredentials: { loginId: string; temporaryPassword: string };
  };
  assert.equal(issuedData.member.hasAccount, true);
  assert.equal(issuedData.issuedCredentials.loginId, createdData.member.loginId);
  assert.ok(issuedData.issuedCredentials.temporaryPassword.length >= 10);

  // 7. Issuing a second time returns 409 Conflict
  const issueAgain = await call(`/api/members/${createdData.member.id}/issue-account`, 'POST');
  assert.equal(issueAgain.status, 409);

  // 8. Login now succeeds with the issued temporary password
  const loginOk = await call(
    '/api/auth/login',
    'POST',
    {
      loginId: issuedData.issuedCredentials.loginId,
      password: issuedData.issuedCredentials.temporaryPassword,
    },
    ''
  );
  assert.equal(loginOk.status, 200);
  const loginData = (await loginOk.json()) as { user: { mustChangePassword?: boolean } };
  assert.equal(loginData.user.mustChangePassword, true);
});
