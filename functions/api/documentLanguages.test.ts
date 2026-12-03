import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { onRequest } from './[[path]]';

test('D1 migrates legacy documents and persists, shares, and reverts multilingual drafts', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const migration = (name: string) => sqlite.exec(readFileSync(new URL(`../../migrations/${name}`, import.meta.url), 'utf8'));
  for (const name of [
    '0001_init.sql', '0002_document_versions.sql', '0003_document_tags.sql',
    '0004_archived_status.sql', '0005_member_groups_and_author_role.sql',
    '0006_password_reset_tokens.sql', '0007_design_library.sql',
    '0008_session_revocation.sql', '0009_temporary_password_rotation.sql',
  ]) migration(name);
  sqlite.exec(`INSERT INTO official_documents (
    id, doc_number, branch_code, direction, category, title, sender_name, sender_org,
    recipient_name, recipient_org, body_html, security_level, status, design_json, created_by, created_at, updated_at
  ) VALUES ('legacy', 'KCN-LEGACY', 'HQ', 'outbound', 'notice', 'Legacy', 'A', 'Org',
    'B', 'Org', '<p>Legacy body</p>', 'internal', 'draft', '{}', 'kcn-admin', '2026', '2026')`);
  sqlite.exec(`INSERT INTO document_versions (
    id, document_id, version_number, doc_number, title, category, sender_name, sender_org,
    recipient_name, recipient_org, body_html, security_level, status, design_json, saved_by, saved_at
  ) VALUES ('legacy-v1', 'legacy', 1, 'KCN-LEGACY', 'Legacy', 'notice', 'A', 'Org',
    'B', 'Org', '<p>Legacy body</p>', 'internal', 'draft', '{}', 'kcn-admin', '2026')`);
  migration('0010_document_languages.sql');
  for (const table of ['official_documents', 'document_versions']) {
    const row = sqlite.prepare(`SELECT default_lang, title_ko, content_ko, title_en FROM ${table}`).get();
    assert.equal(row?.default_lang, 'ko');
    assert.equal(row?.title_ko, 'Legacy');
    assert.equal(row?.content_ko, '<p>Legacy body</p>');
    assert.equal(row?.title_en, null);
  }

  const db = {
    prepare(query: string) {
      let params: SQLInputValue[] = [];
      const statement = {
        bind(...values: unknown[]) {
          params = values as SQLInputValue[];
          return statement;
        },
        async first<T>() { return (sqlite.prepare(query).get(...params) ?? null) as T | null; },
        async all<T>() { return { results: sqlite.prepare(query).all(...params) as T[] }; },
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
  const env = { DB: db, SESSION_SECRET: 'synthetic-test-secret', ADMIN_PASSCODE: 'synthetic-test-password' };
  const call = (path: string, body: unknown, token?: string) => onRequest({
    env,
    request: new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  });
  const login = await call('/api/auth/login', { loginId: 'kcn-admin', password: 'synthetic-test-password' });
  assert.equal(login.status, 200);
  const { token } = await login.json() as { token: string };
  const translations = {
    ko: { title: '제목', bodyHtml: '<p>본문</p>' },
    en: { title: 'Title', bodyHtml: '<table class="x"><tr><td>Body</td></tr></table>' },
    id: { title: 'Judul', bodyHtml: '<p>Isi</p>' },
  };
  const create = await call('/api/documents', { docNumber: 'KCN-TEST-1', defaultLang: 'en', translations }, token);
  assert.equal(create.status, 201, await create.clone().text());
  const created = (await create.json() as { document: { id: string; title: string; bodyHtml: string; versions: { id: string }[] } }).document;
  assert.equal(created.title, 'Title');
  assert.equal(created.bodyHtml, translations.en.bodyHtml);
  const initialVersion = created.versions[0].id;
  const edited = structuredClone(translations);
  edited.id.bodyHtml = '<p>Edited</p>';
  const update = await call('/api/documents', { id: created.id, defaultLang: 'en', translations: edited }, token);
  assert.equal(update.status, 200, await update.clone().text());
  const revert = await call(`/api/documents/${created.id}/versions/${initialVersion}/revert`, {}, token);
  assert.equal(revert.status, 200, await revert.clone().text());
  const reverted = (await revert.json() as { document: { translations: typeof translations } }).document;
  assert.deepEqual(reverted.translations, translations);
  const row = sqlite.prepare('SELECT * FROM official_documents WHERE id = ?').get(created.id);
  assert.equal(row?.content_id, '<p>Isi</p>');
  assert.equal(row?.default_lang, 'en');

  sqlite.prepare(`INSERT INTO share_links (token, document_id, expires_at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?)`).run('synthetic-token', created.id, '2099-01-01', 'kcn-admin', '2026');
  const share = await call('/api/share/synthetic-token/access', {});
  assert.equal(share.status, 200, await share.clone().text());
  const shared = await share.json() as { defaultLang: string; translations: typeof translations };
  assert.equal(shared.defaultLang, 'en');
  assert.deepEqual(shared.translations, translations);
  assert.equal((await call('/api/translate', {}, token)).status, 503);
  sqlite.close();
});
