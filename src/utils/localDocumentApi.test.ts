import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePort) => server.listen(0, '127.0.0.1', resolvePort));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test port available.');
  await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  return address.port;
}

test('local API saves multilingual drafts and exposes a development-only mock', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'kcn-language-test-'));
  const staticHtml = '<html>' + 'static content '.repeat(200) + '</html>';
  mkdirSync(join(directory, 'dist'));
  writeFileSync(join(directory, 'dist', 'index.html'), staticHtml);
  const port = await unusedPort();
  const root = resolve(import.meta.dirname, '../..');
  let server: ChildProcess | undefined;
  const start = async (mode: 'development' | 'production') => {
    server = spawn(process.execPath, ['--import', join(root, 'node_modules/tsx/dist/loader.mjs'), join(root, 'server.ts')], {
      cwd: directory,
      env: {
        PATH: process.env.PATH,
        HOME: directory,
        NODE_ENV: mode,
        PORT: String(port),
        SESSION_SECRET: 'synthetic-session-secret',
        ADMIN_PASSCODE: 'synthetic-admin-password',
      },
      stdio: 'ignore',
    });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('Local test server exited before starting.');
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return;
      } catch {
        await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      }
    }
    throw new Error('Local test server did not start.');
  };
  const stop = async () => {
    if (!server || server.exitCode !== null) return;
    const child = server;
    await new Promise<void>((resolveExit) => {
      child.once('exit', () => resolveExit());
      child.kill('SIGTERM');
    });
  };
  const call = (path: string, body: unknown, token?: string) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  try {
    await start('development');
    const login = await call('/api/auth/login', { loginId: 'kcn-admin', password: 'synthetic-admin-password' });
    assert.equal(login.status, 200);
    const { token } = await login.json() as { token: string };
    const html = '<p class="x"><strong>원본</strong></p>';
    const mock = await call('/api/translate', { title: '제목', htmlContent: html, sourceLang: 'ko', targetLang: 'en' }, token);
    assert.deepEqual(await mock.json(), {
      translatedTitle: '[MOCK-en] 제목', translatedHtml: `[MOCK-en] ${html}`, mock: true,
    });
    assert.equal((await call('/api/translate', { title: 'x', htmlContent: '', sourceLang: 'ko', targetLang: 'ko' }, token)).status, 400);
    assert.equal((await call('/api/translate', {}, undefined)).status, 401);
    const translations = {
      ko: { title: '제목', bodyHtml: html },
      en: { title: 'Title', bodyHtml: '<p>Body</p>' },
    };
    const create = await call('/api/documents', { docNumber: 'KCN-TEST-LOCAL', defaultLang: 'ko', translations }, token);
    assert.equal(create.status, 201, await create.clone().text());
    const { document } = await create.json() as { document: { id: string; translations: typeof translations } };
    assert.deepEqual(document.translations, translations);
    assert.equal((await call(`/api/documents/${document.id}/approval`, { decision: 'approved' }, token)).status, 409);
    const pending = await call('/api/documents', {
      title: 'Private document',
      bodyHtml: '<p>Private content</p>',
      status: 'pending_approval',
      approvalSteps: [{ approverId: 'mem-hq-001' }],
    }, token);
    assert.equal(pending.status, 201);
    const pendingDoc = (await pending.json() as { document: { id: string } }).document;
    const approved = await call(`/api/documents/${pendingDoc.id}/approval`, { decision: 'approved' }, token);
    assert.equal(approved.status, 200);
    const approvedDoc = (await approved.json() as { document: { verificationToken: string } }).document;
    const verification = await call(`/api/share/${approvedDoc.verificationToken}/access`, {});
    assert.equal(verification.status, 200);
    const verificationPayload = await verification.json() as Record<string, unknown>;
    assert.equal(verificationPayload.verificationOnly, true);
    assert.equal('bodyHtml' in verificationPayload, false);
    const untrustedPdf = await call(`/api/documents/${pendingDoc.id}/dispatch`, {
      channel: 'email',
      target: 'recipient@example.test',
      pdfBase64: 'JVBERi0=',
    }, token);
    assert.equal(untrustedPdf.status, 503);
    await stop();
    await start('production');
    const nextLogin = await call('/api/auth/login', { loginId: 'kcn-admin', password: 'synthetic-admin-password' });
    const nextToken = (await nextLogin.json() as { token: string }).token;
    const compressed = await new Promise<{ encoding: string | undefined; body: Buffer }>((resolveResponse, reject) => {
      get(`http://127.0.0.1:${port}/`, { headers: { 'Accept-Encoding': 'gzip' } }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => resolveResponse({ encoding: response.headers['content-encoding'], body: Buffer.concat(chunks) }));
        response.on('error', reject);
      }).on('error', reject);
    });
    assert.equal(compressed.encoding, 'gzip');
    assert.equal(gunzipSync(compressed.body).toString(), staticHtml);
    const identity = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'Accept-Encoding': 'identity' } });
    assert.equal(identity.headers.get('content-encoding'), null);
    assert.equal(await identity.text(), staticHtml);
    const bootstrap = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
      headers: { Authorization: `Bearer ${nextToken}`, 'Accept-Encoding': 'gzip' },
    });
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.headers.get('content-encoding'), null);
    assert.ok((await bootstrap.text()).length > 1024);
    const update = await call('/api/documents', { id: document.id, defaultLang: 'ko', translations }, nextToken);
    assert.equal(update.status, 200, await update.clone().text());
    assert.deepEqual((await update.json() as { document: { translations: typeof translations } }).document.translations, translations);
    assert.equal((await call('/api/translate', {}, nextToken)).status, 503);
  } finally {
    await stop();
    rmSync(directory, { recursive: true, force: true });
  }
});
