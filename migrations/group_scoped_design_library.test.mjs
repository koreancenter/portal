import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('group design migration preserves the shared library and scopes new rows', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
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
  ]) db.exec(migration(name));

  db.prepare(`INSERT INTO design_section_presets
    (id, type, name, html, created_by, created_at, updated_at)
    VALUES ('shared-header', 'header', 'Shared', '<p>Shared</p>', 'admin', '2026', '2026')`).run();
  db.prepare(`INSERT INTO design_assets
    (id, name, category, data_url, mime_type, created_by, created_at)
    VALUES ('shared-logo', 'Shared Logo', 'logo', 'data:image/png;base64,AA==',
            'image/png', 'admin', '2026')`).run();

  db.exec(migration('0015_group_scoped_design_library.sql'));
  assert.equal(
    db.prepare('SELECT group_code FROM design_section_presets WHERE id = ?').get('shared-header').group_code,
    null
  );
  assert.equal(
    db.prepare('SELECT group_code FROM design_assets WHERE id = ?').get('shared-logo').group_code,
    null
  );

  db.prepare(`INSERT INTO design_section_presets
    (id, type, name, html, group_code, created_by, created_at, updated_at)
    VALUES ('hq-header', 'header', 'HQ', '<p>HQ</p>', 'HQ', 'manager', '2026', '2026')`).run();
  db.prepare(`INSERT INTO group_design_defaults
    (group_code, design_json, updated_by, updated_at)
    VALUES ('HQ', '{}', 'manager', '2026')`).run();
  assert.equal(db.prepare('SELECT count(*) AS count FROM design_section_presets WHERE group_code = ?').get('HQ').count, 1);
  db.prepare("DELETE FROM member_groups WHERE code = 'HQ'").run();
  assert.equal(db.prepare('SELECT count(*) AS count FROM design_section_presets WHERE group_code = ?').get('HQ').count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM group_design_defaults').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM design_assets WHERE id = ?').get('shared-logo').count, 1);
  db.close();
});
