import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { onRequest } from './[[path]]';

function createDb() {
  const sqlite = new DatabaseSync(':memory:');
  const migrationNames = [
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
    '0016_schedule_events.sql',
  ];
  for (const name of migrationNames) {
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
    async batch(
      statements: {
        run: () => Promise<{ success: boolean; meta?: { changes?: number } }>;
      }[]
    ) {
      return Promise.all(statements.map((statement) => statement.run()));
    },
  };
}

function createHarness() {
  const db = createDb();
  const secret = 'schedule-test-secret';
  const env = { DB: db, SESSION_SECRET: secret };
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
  const insertMember = (id: string, branchCode: string, role = 'member') => {
    db.sqlite.prepare(`INSERT INTO members
      (id, login_id, password_hash, full_name, email, organization, branch_code, branch_name,
       role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
      VALUES (?, ?, 'hash', ?, ?, 'Org', ?, ?, ?, 'active', 'GLOBAL', '2026', '2029', '2026', '2026')`)
      .run(id, id, id, `${id}@example.test`, branchCode, branchCode, role);
  };
  const addMembership = (id: string, groupCode: string, groupRole: string) => {
    db.sqlite.prepare('INSERT INTO group_memberships VALUES (?, ?, ?, ?)')
      .run(groupCode, id, groupRole, '2026');
  };

  return { db, token, call, insertMember, addMembership };
}

test('schedule range queries enforce visibility, overlap, and linked document access', async () => {
  const { db, token, call, insertMember, addMembership } = createHarness();
  insertMember('hq-viewer', 'HQ');
  insertMember('sub-viewer', 'SUB');
  addMembership('hq-viewer', 'HQ', 'viewer');
  addMembership('sub-viewer', 'SUB', 'viewer');
  const admin = token('admin-root', 'HQ', 'admin');
  const hqViewer = token('hq-viewer', 'HQ');
  const subViewer = token('sub-viewer', 'SUB');

  const createDocument = async (title: string, securityLevel: string) => {
    const response = await call('/api/documents', 'POST', admin, {
      title,
      branchCode: 'HQ',
      securityLevel,
    });
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json() as { document: { id: string } }).document.id;
  };
  const visibleDocumentId = await createDocument('Visible memo', 'internal');
  const hiddenDocumentId = await createDocument('Restricted memo', 'restricted');
  const eventInput = {
    title: 'HQ planning',
    scope: 'group',
    groupIds: ['HQ'],
    documentIds: [visibleDocumentId, hiddenDocumentId],
    startAt: '2026-07-01T22:00:00.000Z',
    endAt: '2026-07-02T02:00:00.000Z',
  };
  const created = await call('/api/schedule', 'POST', admin, eventInput);
  assert.equal(created.status, 201, await created.clone().text());
  const eventId = (await created.json() as { event: { id: string } }).event.id;

  const organizationEvent = await call('/api/schedule', 'POST', admin, {
    title: 'Organization event',
    startAt: '2026-07-02T12:00:00.000Z',
    endAt: '2026-07-02T13:00:00.000Z',
  });
  assert.equal(organizationEvent.status, 201, await organizationEvent.clone().text());
  const organizationEventId =
    (await organizationEvent.json() as { event: { id: string } }).event.id;

  const allDay = await call('/api/schedule', 'POST', admin, {
    title: 'All-day planning',
    scope: 'group',
    groupIds: ['HQ'],
    isAllDay: true,
    startAt: '2026-07-02',
    endAt: '2026-07-02',
  });
  assert.equal(allDay.status, 201, await allDay.clone().text());
  const otherGroup = await call('/api/schedule', 'POST', admin, {
    title: 'SUB planning',
    scope: 'group',
    groupIds: ['SUB'],
    startAt: '2026-07-02T09:00:00.000Z',
    endAt: '2026-07-02T10:00:00.000Z',
  });
  assert.equal(otherGroup.status, 201, await otherGroup.clone().text());
  const otherGroupEventId = (await otherGroup.json() as { event: { id: string } }).event.id;
  const outOfRange = await call('/api/schedule', 'POST', admin, {
    title: 'Outside range',
    startAt: '2026-07-03T00:00:00.000Z',
    endAt: '2026-07-03T01:00:00.000Z',
  });
  assert.equal(outOfRange.status, 201, await outOfRange.clone().text());

  const response = await call(
    '/api/schedule?from=2026-07-02&to=2026-07-02',
    'GET',
    hqViewer
  );
  assert.equal(response.status, 200, await response.clone().text());
  const events = (await response.json() as {
    events: { id: string; groupIds: string[]; documents: { id: string }[] }[];
  }).events;
  assert.deepEqual(new Set(events.map((event) => event.id)), new Set([
    eventId,
    organizationEventId,
    (await allDay.json() as { event: { id: string } }).event.id,
  ]));
  const linkedEvent = events.find((event) => event.id === eventId);
  assert.deepEqual(linkedEvent?.groupIds, ['HQ']);
  assert.deepEqual(linkedEvent?.documents.map((document) => document.id), [visibleDocumentId]);

  const subResponse = await call(
    '/api/schedule?from=2026-07-02&to=2026-07-02',
    'GET',
    subViewer
  );
  const subEvents = (await subResponse.json() as { events: { id: string }[] }).events;
  assert.ok(subEvents.some((event) => event.id === otherGroupEventId));
  assert.ok(subEvents.some((event) => event.id === organizationEventId));
  assert.ok(!subEvents.some((event) => event.id === eventId));
  assert.equal((await call('/api/schedule?from=bad&to=2026-07-02', 'GET', hqViewer)).status, 400);
  db.sqlite.close();
});

test('schedule group authors are scoped and event owners or group admins manage events', async () => {
  const { db, token, call, insertMember, addMembership } = createHarness();
  insertMember('hq-author', 'HQ', 'author');
  insertMember('hq-other-author', 'HQ', 'author');
  insertMember('hq-manager', 'HQ');
  insertMember('hq-viewer', 'HQ');
  insertMember('sub-author', 'SUB', 'author');
  addMembership('hq-author', 'HQ', 'author');
  addMembership('hq-other-author', 'HQ', 'author');
  addMembership('hq-manager', 'HQ', 'group_admin');
  addMembership('hq-viewer', 'HQ', 'viewer');
  addMembership('sub-author', 'SUB', 'author');
  const author = token('hq-author', 'HQ', 'author');
  const otherAuthor = token('hq-other-author', 'HQ', 'author');
  const manager = token('hq-manager', 'HQ');
  const viewer = token('hq-viewer', 'HQ');
  const subAuthor = token('sub-author', 'SUB', 'author');
  const admin = token('admin-root', 'HQ', 'admin');
  const eventInput = {
    title: 'Author-owned event',
    scope: 'group',
    groupIds: ['HQ'],
    startAt: '2026-08-01T10:00:00.000Z',
    endAt: '2026-08-01T11:00:00.000Z',
    timezone: 'Asia/Jakarta',
  };

  assert.equal((await call('/api/schedule', 'POST', author, { ...eventInput, scope: 'org', groupIds: [] })).status, 403);
  assert.equal((await call('/api/schedule', 'POST', author, { ...eventInput, groupIds: ['SUB'] })).status, 403);
  assert.equal((await call('/api/schedule', 'POST', subAuthor, { ...eventInput, groupIds: ['HQ'] })).status, 403);
  assert.equal((await call('/api/schedule', 'POST', viewer, eventInput)).status, 403);
  assert.equal((await call('/api/schedule', 'POST', admin, {
    title: 'Invalid time zone',
    startAt: '2026-08-01T10:00:00.000Z',
    endAt: '2026-08-01T11:00:00.000Z',
    timezone: 'Not/A_Timezone',
  })).status, 400);

  const created = await call('/api/schedule', 'POST', author, eventInput);
  assert.equal(created.status, 201, await created.clone().text());
  const eventId = (await created.json() as { event: { id: string } }).event.id;
  assert.equal((await call(`/api/schedule/${eventId}`, 'PATCH', otherAuthor, { title: 'Not owner' })).status, 403);
  assert.equal((await call(`/api/schedule/${eventId}`, 'DELETE', otherAuthor)).status, 403);
  const updated = await call(`/api/schedule/${eventId}`, 'PATCH', author, { title: 'Updated event' });
  assert.equal(updated.status, 200, await updated.clone().text());
  assert.equal((await updated.json() as { event: { title: string; timezone: string } }).event.title, 'Updated event');
  const managerUpdated = await call(`/api/schedule/${eventId}`, 'PATCH', manager, { description: 'Manager edit' });
  assert.equal(managerUpdated.status, 200, await managerUpdated.clone().text());
  assert.equal((await call(`/api/schedule/${eventId}`, 'DELETE', manager)).status, 200);

  const auditActions = db.sqlite.prepare(
    "SELECT action FROM privacy_audit_logs WHERE action LIKE 'schedule_event_%' ORDER BY timestamp"
  ).all() as { action: string }[];
  assert.deepEqual(auditActions.map(({ action }) => action).sort(), [
    'schedule_event_created',
    'schedule_event_deleted',
    'schedule_event_updated',
    'schedule_event_updated',
  ]);
  db.sqlite.close();
});
