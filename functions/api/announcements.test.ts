import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { onRequest } from './[[path]]';

function createDb() {
  const sqlite = new DatabaseSync(':memory:');
  const migrate = (name: string) =>
    sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'));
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
  ]) {
    migrate(name);
  }

  return {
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
    async batch(
      statements: {
        run: () => Promise<{ success: boolean; meta?: { changes?: number } }>;
      }[]
    ) {
      return Promise.all(statements.map((statement) => statement.run()));
    },
  };
}

test('announcements enforce author permissions and group audiences', async () => {
  const env = {
    DB: createDb(),
    SESSION_SECRET: 'synthetic-test-secret',
    ADMIN_PASSCODE: 'synthetic-admin-password',
  };
  const call = (
    path: string,
    body?: unknown,
    token?: string,
    method: 'GET' | 'POST' | 'DELETE' = 'POST'
  ) =>
    onRequest({
      env,
      request: new Request(`http://localhost${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(method === 'GET' || body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    });

  const adminLogin = await call('/api/auth/login', {
    loginId: 'kcn-admin',
    password: 'synthetic-admin-password',
  });
  const { token: adminToken } = (await adminLogin.json()) as { token: string };

  const createMember = async (
    loginId: string,
    role: 'author' | 'member',
    branchCode: string
  ) => {
    const response = await call(
      '/api/members',
      {
        loginId,
        fullName: loginId,
        email: `${loginId}@example.com`,
        phone: '',
        organization: 'KCN',
        branchCode,
        branchName: branchCode,
        title: role,
        role,
        jurisdiction: 'GLOBAL',
        consentPipa: true,
        consentUuPdp: true,
        consentCrossBorder: true,
      },
      adminToken
    );
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()) as {
      member: { id: string };
      issuedCredentials: { loginId: string; temporaryPassword: string };
    };
  };

  const author = await createMember('announcement-author', 'author', 'HQ');
  const member = await createMember('announcement-member', 'member', 'HQ');
  const otherMember = await createMember('other-member', 'member', 'SUB');

  const loginMember = async (credentials: { loginId: string; temporaryPassword: string }) => {
    const response = await call('/api/auth/login', {
      loginId: credentials.loginId,
      password: credentials.temporaryPassword,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const initialToken = (await response.json() as { token: string }).token;
    const changePassword = await call(
      '/api/auth/change-password',
      {
        currentPassword: credentials.temporaryPassword,
        newPassword: `Changed-${credentials.loginId}-Password!`,
      },
      initialToken
    );
    assert.equal(changePassword.status, 200, await changePassword.clone().text());
    return (await changePassword.json() as { token: string }).token;
  };

  const authorToken = await loginMember(author.issuedCredentials);
  const memberToken = await loginMember(member.issuedCredentials);
  const otherMemberToken = await loginMember(otherMember.issuedCredentials);

  const createAnnouncement = await call(
    '/api/announcements',
    {
      title: 'HQ member notice',
      bodyHtml: '<p>Member update</p>',
      audienceScope: 'groups',
      groupCodes: ['HQ'],
      priority: 'important',
      status: 'published',
      pinned: true,
    },
    authorToken
  );
  assert.equal(createAnnouncement.status, 201, await createAnnouncement.clone().text());
  const { announcement } = (await createAnnouncement.json()) as {
    announcement: { id: string; authorId: string; canManage: boolean };
  };
  assert.equal(announcement.authorId, author.member.id);
  assert.equal(announcement.canManage, true);

  const futureAnnouncement = await call(
    '/api/announcements',
    {
      title: 'Future organization notice',
      bodyHtml: '<p>Later</p>',
      audienceScope: 'organization',
      groupCodes: [],
      priority: 'normal',
      status: 'published',
      pinned: false,
      publishAt: new Date(Date.now() + 60_000).toISOString(),
    },
    authorToken
  );
  assert.equal(futureAnnouncement.status, 201);

  const draftAnnouncement = await call(
    '/api/announcements',
    {
      title: 'Private draft',
      bodyHtml: '<p>Draft</p>',
      audienceScope: 'organization',
      groupCodes: [],
      priority: 'normal',
      status: 'draft',
      pinned: false,
    },
    authorToken
  );
  assert.equal(draftAnnouncement.status, 201);

  const forbiddenCreate = await call(
    '/api/announcements',
    {
      title: 'Member cannot publish',
      bodyHtml: '<p>No</p>',
      audienceScope: 'organization',
      groupCodes: [],
      status: 'published',
    },
    memberToken
  );
  assert.equal(forbiddenCreate.status, 403);

  const memberAnnouncements = await call('/api/announcements', undefined, memberToken, 'GET');
  const memberItems = (await memberAnnouncements.json() as {
    announcements: Array<{ id: string; title: string }>;
  }).announcements;
  assert.deepEqual(memberItems.map((item) => item.id), [announcement.id]);

  const otherAnnouncements = await call('/api/announcements', undefined, otherMemberToken, 'GET');
  assert.deepEqual(
    (await otherAnnouncements.json() as { announcements: unknown[] }).announcements,
    []
  );

  const read = await call(`/api/announcements/${announcement.id}/read`, {}, memberToken);
  assert.equal(read.status, 200);
  assert.ok(
    ((await read.json()) as { announcement: { readAt?: string } }).announcement.readAt
  );

  const forbiddenUpdate = await call(
    '/api/announcements',
    {
      id: announcement.id,
      title: 'Hijacked',
      bodyHtml: '<p>No</p>',
      audienceScope: 'organization',
      groupCodes: [],
      status: 'published',
    },
    memberToken
  );
  assert.equal(forbiddenUpdate.status, 403);

  const superAdminDelete = await call(
    `/api/announcements/${announcement.id}`,
    undefined,
    adminToken,
    'DELETE'
  );
  assert.equal(superAdminDelete.status, 200);
});
