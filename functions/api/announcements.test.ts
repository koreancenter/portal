import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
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
    '0013_group_roles_and_visibility.sql',
    '0014_attachment_ownership.sql',
    '0015_group_scoped_design_library.sql',
    '0017_group_visible_groups.sql',
  ]) {
    migrate(name);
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
    async batch(
      statements: {
        run: () => Promise<{ success: boolean; meta?: { changes?: number } }>;
      }[]
    ) {
      return Promise.all(statements.map((statement) => statement.run()));
    },
  };
}

test('group roles and directory visibility are enforced independently of global roles', async () => {
  const db = createDb();
  const secret = 'synthetic-test-secret';
  const objects = new Map<string, ArrayBuffer>();
  const env = {
    DB: db, SESSION_SECRET: secret, ADMIN_PASSCODE: 'synthetic-admin-password',
    R2_DOCS: {
      async put(key: string, value: ArrayBuffer | ReadableStream | string) {
        if (!(value instanceof ArrayBuffer)) throw new Error('Unexpected test payload');
        objects.set(key, value);
      },
      async get(key: string) {
        const value = objects.get(key);
        return value ? { body: new Response(value).body! } : null;
      },
    },
  };
  const insertMember = (id: string, branch: string, role = 'member') => {
    db.sqlite.prepare(`INSERT INTO members
      (id, login_id, password_hash, full_name, email, organization, branch_code, branch_name,
       role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
      VALUES (?, ?, 'hash', ?, ?, 'Org', ?, ?, ?, 'active', 'GLOBAL', '2026', '2029', '2026', '2026')`)
      .run(id, id, id, `${id}@example.test`, branch, branch, role);
  };
  const addMembership = (id: string, group: string, role: string) => {
    db.sqlite.prepare('INSERT INTO group_memberships VALUES (?, ?, ?, ?)').run(group, id, role, '2026');
  };
  const token = (id: string, branch: string, role = 'member') => {
    const body = Buffer.from(JSON.stringify({
      id, loginId: id === 'admin-root' ? 'kcn-admin' : id, fullName: id, role,
      branchCode: branch, branchName: branch, sessionVersion: 0, exp: Date.now() + 60_000,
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
  insertMember('viewer', 'HQ', 'author');
  insertMember('writer', 'HQ');
  insertMember('approver', 'HQ');
  insertMember('manager', 'HQ');
  insertMember('other', 'SUB');
  insertMember('selected', 'DPS');
  addMembership('viewer', 'HQ', 'viewer');
  addMembership('writer', 'HQ', 'author');
  addMembership('approver', 'HQ', 'approver');
  addMembership('manager', 'HQ', 'group_admin');
  addMembership('other', 'SUB', 'viewer');
  addMembership('selected', 'DPS', 'viewer');
  const admin = token('admin-root', 'HQ', 'admin');
  const viewer = token('viewer', 'HQ', 'author');
  const writer = token('writer', 'HQ');
  const approver = token('approver', 'HQ');
  const manager = token('manager', 'HQ');

  const writerBootstrap = await call('/api/bootstrap', 'GET', writer);
  const writerMemberships = (await writerBootstrap.json() as { groupMemberships: { groupCode: string; groupRole: string }[] }).groupMemberships;
  assert.deepEqual(writerMemberships.map(({ groupCode, groupRole }) => ({ groupCode, groupRole })), [
    { groupCode: 'HQ', groupRole: 'author' },
  ]);
  const eligible = await call('/api/groups/HQ/approvers', 'GET', writer);
  assert.equal(eligible.status, 200);
  const candidates = await eligible.json() as { approvers: { id: string }[]; reviewerIds: string[] };
  assert.deepEqual(candidates.approvers.map(({ id }) => id), ['approver']);
  assert.deepEqual(candidates.reviewerIds.sort(), ['approver', 'manager', 'writer']);
  assert.equal((await call('/api/groups/SUB/approvers', 'GET', writer)).status, 403);
  assert.equal((await call('/api/documents', 'POST', viewer, { title: 'Denied', branchCode: 'HQ' })).status, 403);
  assert.equal((await call('/api/templates', 'POST', viewer, { name: 'Denied' })).status, 403);
  assert.equal((await call('/api/announcements', 'POST', viewer, { title: 'Denied', bodyHtml: '<p>No</p>' })).status, 403);
  assert.equal((await call('/api/documents', 'POST', writer, { title: 'Denied', branchCode: 'SUB' })).status, 403);
  const draft = await call('/api/documents', 'POST', writer, { title: 'Draft', branchCode: 'HQ' });
  assert.equal(draft.status, 201, await draft.clone().text());
  const draftId = (await draft.json() as { document: { id: string } }).document.id;
  assert.equal((await call('/api/documents', 'POST', viewer, { id: draftId, title: 'Denied' })).status, 403);
  assert.equal((await call('/api/documents', 'POST', writer, { id: draftId, title: 'Denied', branchCode: 'SUB' })).status, 403);
  assert.equal((await call('/api/groups/SUB/members/other', 'PUT', manager, { groupRole: 'author' })).status, 403);
  assert.equal((await call('/api/groups/HQ/members/viewer', 'PUT', manager, { groupRole: 'group_admin' })).status, 403);
  assert.equal((await call('/api/groups/HQ/members/manager', 'DELETE', manager)).status, 403);
  assert.equal((await call('/api/groups/HQ/members/viewer', 'PUT', manager, { groupRole: 'author' })).status, 200);
  assert.equal((await call('/api/groups/HQ/members/viewer', 'PUT', manager, { groupRole: 'viewer' })).status, 200);
  assert.equal((await call('/api/groups', 'POST', viewer, { code: 'HQ', name: 'Unauthorized' })).status, 403);

  const groupPreset = await call('/api/design/presets', 'POST', manager, {
    groupCode: 'HQ', type: 'header', name: 'HQ Letterhead', html: '<p>HQ</p>',
  });
  assert.equal(groupPreset.status, 201, await groupPreset.clone().text());
  const groupPresetId = (await groupPreset.json() as { preset: { id: string; groupCode: string } }).preset;
  assert.equal(groupPresetId.groupCode, 'HQ');
  const groupAsset = await call('/api/design/assets', 'POST', manager, {
    groupCode: 'HQ', name: 'HQ Seal', category: 'seal',
    dataUrl: 'data:image/png;base64,AA==', mimeType: 'image/png',
  });
  assert.equal(groupAsset.status, 201, await groupAsset.clone().text());
  const groupAssetId = (await groupAsset.json() as { asset: { id: string; groupCode: string } }).asset;
  assert.equal(groupAssetId.groupCode, 'HQ');
  assert.equal((await call('/api/design/assets', 'POST', writer, {
    groupCode: 'HQ', name: 'Author Denied', category: 'logo',
    dataUrl: 'data:image/png;base64,AA==', mimeType: 'image/png',
  })).status, 403);
  assert.equal((await call('/api/design/presets', 'POST', writer, {
    groupCode: 'HQ', type: 'header', name: 'Author Denied', html: '<p>Denied</p>',
  })).status, 403);
  assert.equal((await call('/api/design/presets', 'POST', approver, {
    groupCode: 'HQ', type: 'header', name: 'Approver Denied', html: '<p>Denied</p>',
  })).status, 403);
  assert.equal((await call('/api/design/presets', 'POST', manager, {
    groupCode: 'SUB', type: 'header', name: 'Cross-Group Denied', html: '<p>Denied</p>',
  })).status, 403);
  assert.equal((await call('/api/design/presets', 'POST', manager, {
    type: 'header', name: 'Global Scope Denied', html: '<p>Denied</p>',
  })).status, 403);
  assert.equal((await call(`/api/design/presets/${groupPresetId.id}`, 'DELETE', writer)).status, 404);
  const sharedPreset = await call('/api/design/presets', 'POST', admin, {
    type: 'header', name: 'Shared Letterhead', html: '<p>Shared</p>',
  });
  assert.equal(sharedPreset.status, 201, await sharedPreset.clone().text());
  const sharedPresetId = (await sharedPreset.json() as { preset: { id: string } }).preset.id;
  assert.equal((await call(`/api/design/presets/${sharedPresetId}`, 'DELETE', manager)).status, 404);
  const groupDefault = await call('/api/design/defaults', 'POST', manager, {
    groupCode: 'HQ', design: { organizationTitle: 'HQ Official Office' },
  });
  assert.equal(groupDefault.status, 200, await groupDefault.clone().text());
  const subPreset = await call('/api/design/presets', 'POST', admin, {
    groupCode: 'SUB', type: 'header', name: 'SUB Letterhead', html: '<p>SUB</p>',
  });
  assert.equal(subPreset.status, 201, await subPreset.clone().text());
  const subPresetId = (await subPreset.json() as { preset: { id: string } }).preset.id;
  assert.equal((await call('/api/design/defaults', 'POST', manager, {
    groupCode: 'HQ', design: { headerPresetId: subPresetId },
  })).status, 400);
  const subAsset = await call('/api/design/assets', 'POST', admin, {
    groupCode: 'SUB', name: 'SUB Seal', category: 'seal',
    dataUrl: 'data:image/png;base64,AA==', mimeType: 'image/png',
  });
  assert.equal(subAsset.status, 201, await subAsset.clone().text());
  const subAssetId = (await subAsset.json() as { asset: { id: string } }).asset.id;
  assert.equal((await call('/api/design/defaults', 'POST', manager, {
    groupCode: 'HQ', design: { sealAssetId: subAssetId },
  })).status, 400);
  assert.equal((await call('/api/design/defaults', 'POST', writer, {
    groupCode: 'HQ', design: { organizationTitle: 'Unauthorized' },
  })).status, 403);
  const managerBootstrap = await call('/api/bootstrap', 'GET', manager);
  const managerBootstrapData = await managerBootstrap.json() as {
    designLibrary: { headerPresets: { id: string }[] };
    designLibraries: Record<string, {
      headerPresets: { id: string; groupCode: string | null }[];
      assets: { id: string; groupCode: string | null }[];
      defaultDesign: { organizationTitle: string };
    }>;
  };
  const groupDesignLibrary = managerBootstrapData.designLibraries.HQ;
  assert.equal(groupDesignLibrary.defaultDesign.organizationTitle, 'HQ Official Office');
  assert.ok(groupDesignLibrary.headerPresets.some((preset) => preset.id === groupPresetId.id));
  assert.ok(groupDesignLibrary.assets.some((asset) => asset.id === groupAssetId.id));
  assert.ok(!managerBootstrapData.designLibrary.headerPresets.some((preset) => preset.id === groupPresetId.id));
  assert.ok(!('SUB' in managerBootstrapData.designLibraries));

  const pending = await call('/api/documents', 'POST', admin, {
    title: 'Pending', branchCode: 'HQ', status: 'pending_approval',
    approvalSteps: [{ approverId: 'approver' }],
  });
  assert.equal(pending.status, 201, await pending.clone().text());
  const pendingId = (await pending.json() as { document: { id: string } }).document.id;
  db.sqlite.prepare("UPDATE group_memberships SET group_role = 'viewer' WHERE member_id = 'approver'").run();
  assert.equal((await call(`/api/documents/${pendingId}/approval`, 'POST', approver, { decision: 'approved' })).status, 403);
  db.sqlite.prepare("UPDATE group_memberships SET group_role = 'approver' WHERE member_id = 'approver'").run();
  assert.equal((await call(`/api/documents/${pendingId}/approval`, 'POST', approver, { decision: 'approved' })).status, 200);
  const email = await call(`/api/documents/${pendingId}/dispatch`, 'POST', admin, {
    channel: 'email', target: 'recipient@example.test',
  });
  assert.equal(email.status, 200, await email.clone().text());
  assert.equal((await email.json() as { deliveryMode: string }).deliveryMode, 'simulated');
  const withPdf = await call(`/api/documents/${pendingId}/dispatch`, 'POST', admin, {
    channel: 'email', target: 'recipient@example.test', pdfBase64: 'cGRm',
  });
  assert.equal(withPdf.status, 503);
  db.sqlite.prepare('UPDATE official_documents SET dispatches_json = ? WHERE id = ?')
    .run(JSON.stringify([{ id: 'legacy', channel: 'email', pdfKey: 'legacy.pdf' }]), pendingId);
  assert.equal((await call(`/api/documents/${pendingId}/dispatch`, 'POST', admin, {
    channel: 'email', target: 'recipient@example.test',
  })).status, 503);

  const configure = await call('/api/groups', 'POST', admin, {
    code: 'HQ', name: 'HQ', visibilityMode: 'custom', visibleMemberIds: ['selected'],
  });
  assert.equal(configure.status, 200, await configure.clone().text());
  const settings = await call('/api/groups/HQ', 'GET', admin);
  assert.deepEqual((await settings.json() as { group: { visibleMemberIds: string[] } }).group.visibleMemberIds, ['selected']);
  assert.equal((await call('/api/groups/HQ', 'GET', manager)).status, 403);
  assert.equal((await call('/api/groups/HQ/members', 'GET', manager)).status, 200);
  assert.equal((await call('/api/groups/SUB/members', 'GET', manager)).status, 403);
  const managerDirectory = await call('/api/members', 'GET', manager);
  const directory = (await managerDirectory.json() as { members: { id: string; email: string }[] }).members;
  assert.equal(directory.find((member) => member.id === 'writer')?.email, 'writer@example.test');
  assert.notEqual(directory.find((member) => member.id === 'selected')?.email, 'selected@example.test');
  const visibleIds = async (path: string) => {
    const response = await call(path, 'GET', viewer);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json() as { members: { id: string }[] }).members.map((m) => m.id).sort();
  };
  assert.deepEqual(await visibleIds('/api/members'), ['approver', 'manager', 'selected', 'viewer', 'writer']);
  assert.deepEqual(await visibleIds('/api/bootstrap'), ['approver', 'manager', 'selected', 'viewer', 'writer']);
  addMembership('viewer', 'SUB', 'viewer');
  assert.deepEqual(await visibleIds('/api/members'), ['approver', 'manager', 'other', 'selected', 'viewer', 'writer']);
  db.sqlite.prepare("UPDATE member_groups SET visibility_mode = 'all' WHERE code = 'SUB'").run();
  assert.equal((await visibleIds('/api/members')).length, 6);
  assert.equal((await call('/api/members', 'GET', admin)).status, 200);

  const upload = await call('/api/r2/upload', 'POST', writer, {
    fileName: 'secret.txt', contentType: 'text/plain', dataBase64: 'c2VjcmV0',
  });
  assert.equal(upload.status, 201, await upload.clone().text());
  const attachment = await upload.json() as { key: string };
  const privateDoc = await call('/api/documents', 'POST', writer, {
    title: 'Private', branchCode: 'HQ', securityLevel: 'restricted', attachments: [attachment],
  });
  assert.equal(privateDoc.status, 201, await privateDoc.clone().text());
  const privateDocId = (await privateDoc.json() as { document: { id: string } }).document.id;
  assert.equal((await call('/api/documents', 'POST', manager, { id: privateDocId, title: 'Denied' })).status, 403);
  db.sqlite.prepare("UPDATE group_memberships SET group_role = 'author' WHERE member_id = 'other' AND group_code = 'SUB'").run();
  const other = token('other', 'SUB');
  const otherDoc = await call('/api/documents', 'POST', other, {
    title: 'Other', branchCode: 'SUB',
  });
  assert.equal(otherDoc.status, 201, await otherDoc.clone().text());
  const otherDocId = (await otherDoc.json() as { document: { id: string } }).document.id;
  assert.equal((await call(`/api/r2/${attachment.key}`, 'GET', other)).status, 403);
  assert.equal((await call('/api/documents', 'POST', other, {
    id: otherDocId, title: 'Forged attachment', attachments: [attachment],
  })).status, 403);
  assert.equal((await call('/api/documents', 'POST', writer, {
    title: 'Reuse in another document', attachments: [attachment],
  })).status, 403);
  assert.equal((await call(`/api/r2/${attachment.key}`, 'GET', writer)).status, 200);
  db.sqlite.prepare('UPDATE official_documents SET created_by = ? WHERE id = ?').run('manager', privateDocId);
  assert.equal((await call(`/api/r2/${attachment.key}`, 'GET', writer)).status, 403);
  db.sqlite.prepare('UPDATE official_documents SET created_by = ? WHERE id = ?').run('writer', privateDocId);
  assert.equal((await call('/api/documents', 'POST', admin, {
    title: 'Unowned', attachments: [{ key: 'unowned-key' }],
  })).status, 403);
  const uploadForRace = await call('/api/r2/upload', 'POST', writer, { fileName: 'race.txt', dataBase64: 'dGVzdA==' });
  const raceAttachment = await uploadForRace.json() as { key: string };
  const attempts = await Promise.all([1, 2].map((n) => call('/api/documents', 'POST', writer, {
    title: `Concurrent ${n}`, attachments: [raceAttachment],
  })));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 403]);
  const claimedDocs = db.sqlite.prepare('SELECT attachments_json FROM official_documents WHERE attachments_json LIKE ?')
    .all(`%${raceAttachment.key}%`);
  assert.equal(claimedDocs.length, 1);
  db.sqlite.close();
});

test('administrator bootstrap requires a configured setup secret', async () => {
  const env = {
    DB: createDb(),
    SESSION_SECRET: 'synthetic-test-secret',
    ADMIN_BOOTSTRAP_SECRET: '',
  };
  const bootstrap = (setupSecret?: string) => onRequest({
    env,
    request: new Request('http://localhost/api/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'synthetic-test-password', setupSecret }),
    }),
  });
  assert.equal((await bootstrap()).status, 503);
  env.ADMIN_BOOTSTRAP_SECRET = 'synthetic-setup-secret';
  assert.equal((await bootstrap('incorrect')).status, 403);
  assert.equal((await bootstrap('synthetic-setup-secret')).status, 200);
  assert.equal((await bootstrap('synthetic-setup-secret')).status, 409);
});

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
