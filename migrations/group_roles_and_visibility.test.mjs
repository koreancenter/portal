import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

function database() {
  const db = new DatabaseSync(':memory:');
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
  ]) db.exec(migration(name));
  return db;
}

function addMember(db, id, branch, role) {
  db.prepare(`INSERT INTO members
    (id, login_id, password_hash, full_name, email, organization, branch_code, branch_name,
     role, status, jurisdiction, consent_recorded_at, retention_until, created_at, updated_at)
    VALUES (?, ?, 'hash', ?, 'member@example.test', 'Org', ?, ?, ?, 'active', 'GLOBAL',
            '2026-01-01', '2029-01-01', '2026-01-01', '2026-01-01')`)
    .run(id, id, id, branch, `${branch} name`, role);
}

test('backfills configured and member groups and maps legacy roles', () => {
  const db = database();
  db.prepare("INSERT INTO system_config VALUES ('member_groups', ?, '2026-01-01')")
    .run(JSON.stringify([{ code: 'HQ', name: 'Configured HQ' }, { code: 'OPS', name: 'Operations' }]));
  for (const role of ['admin', 'approver', 'author', 'member']) addMember(db, role, 'EXT', role);
  db.exec(migration('0013_group_roles_and_visibility.sql'));

  assert.deepEqual(
    db.prepare('SELECT code, name, visibility_mode FROM member_groups ORDER BY code').all().map(Object.values),
    [['EXT', 'EXT name', 'own_group'], ['HQ', 'Configured HQ', 'own_group'], ['OPS', 'Operations', 'own_group']]
  );
  assert.deepEqual(
    db.prepare('SELECT member_id, group_role, created_at FROM group_memberships ORDER BY member_id').all().map(Object.values),
    [['admin', 'viewer', '2026-01-01'], ['approver', 'approver', '2026-01-01'],
      ['author', 'author', '2026-01-01'], ['member', 'viewer', '2026-01-01']]
  );
  assert.throws(() => db.prepare("UPDATE group_memberships SET group_role = 'admin'").run());
  assert.throws(() => db.prepare("UPDATE member_groups SET visibility_mode = 'invalid'").run());
  db.close();
});

test('backfills default groups and cascades relational rows', () => {
  const db = database();
  addMember(db, 'member', 'HQ', 'member');
  db.exec(migration('0013_group_roles_and_visibility.sql'));
  assert.equal(db.prepare('SELECT count(*) AS count FROM member_groups').get().count, 5);
  db.prepare("INSERT INTO group_visible_members VALUES ('HQ', 'member')").run();
  db.prepare("DELETE FROM members WHERE id = 'member'").run();
  assert.equal(db.prepare('SELECT count(*) AS count FROM group_memberships').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM group_visible_members').get().count, 0);
  db.close();
});

test('attachment backfill quarantines keys referenced by multiple documents', () => {
  const db = database();
  db.exec(migration('0013_group_roles_and_visibility.sql'));
  const insert = db.prepare(`INSERT INTO official_documents
    (id, doc_number, branch_code, direction, category, title, sender_name, sender_org,
     recipient_name, recipient_org, body_html, security_level, status, design_json,
     attachments_json, created_by, created_at, updated_at)
    VALUES (?, ?, 'HQ', 'outbound', 'notice', 'Title', 'A', 'Org',
            'B', 'Org', '', 'internal', 'draft', '{}', ?, 'author', '2026', '2026')`);
  insert.run('one', 'DOC-ONE', JSON.stringify([{ key: 'unique' }, { key: 'shared' }]));
  insert.run('two', 'DOC-TWO', JSON.stringify([{ key: 'shared' }]));
  db.exec(migration('0014_attachment_ownership.sql'));
  const rows = db.prepare('SELECT r2_key, document_id, uploaded_by FROM attachment_ownership ORDER BY r2_key').all();
  assert.deepEqual(rows.map(Object.values), [['unique', 'one', null]]);
  db.close();
});
