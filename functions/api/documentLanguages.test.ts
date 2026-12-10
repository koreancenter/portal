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
  migration('0011_document_review_and_access.sql');
  migration('0012_announcements.sql');
  migration('0013_group_roles_and_visibility.sql');
  migration('0014_attachment_ownership.sql');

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
  const call = (path: string, body: unknown, token?: string, method = 'POST') => onRequest({
    env,
    request: new Request(`http://localhost${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    }),
  });
  const login = await call('/api/auth/login', { loginId: 'kcn-admin', password: 'synthetic-test-password' });
  assert.equal(login.status, 200);
  const { token } = await login.json() as { token: string };
  const restoredSession = await call('/api/auth/session', undefined, token, 'GET');
  assert.equal(restoredSession.status, 200);
  const restoredUser = (await restoredSession.json() as {
    user: { id: string; loginId: string };
  }).user;
  assert.deepEqual(restoredUser, {
    id: 'admin-root',
    loginId: 'kcn-admin',
    fullName: '한국센터 중앙관리자',
    role: 'admin',
    branchCode: 'HQ',
    branchName: '서울 본부',
    passwordManagedByEnv: true,
  });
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
  const draftApproval = await call(`/api/documents/${created.id}/approval`, { decision: 'approved' }, token);
  assert.equal(draftApproval.status, 409);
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

  const reviewerResponse = await call('/api/members', {
    loginId: 'reviewer-one',
    fullName: 'Reviewer One',
    email: 'reviewer-one@example.test',
    phone: '',
    organization: 'KCN',
    branchCode: 'HQ',
    branchName: 'Headquarters',
    title: 'Reviewer',
    role: 'author',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: false,
  }, token);
  assert.equal(reviewerResponse.status, 201, await reviewerResponse.clone().text());
  const reviewerCreated = await reviewerResponse.json() as {
    member: { id: string };
    issuedCredentials: { loginId: string; temporaryPassword: string };
  };
  const otherResponse = await call('/api/members', {
    loginId: 'reviewer-two',
    fullName: 'Reviewer Two',
    email: 'reviewer-two@example.test',
    phone: '',
    organization: 'KCN',
    branchCode: 'HQ',
    branchName: 'Headquarters',
    title: 'Reviewer',
    role: 'author',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: false,
  }, token);
  assert.equal(otherResponse.status, 201, await otherResponse.clone().text());
  const otherCreated = await otherResponse.json() as {
    issuedCredentials: { loginId: string; temporaryPassword: string };
  };
  const reviewerLogin = await call('/api/auth/login', {
    loginId: reviewerCreated.issuedCredentials.loginId,
    password: reviewerCreated.issuedCredentials.temporaryPassword,
  });
  const reviewerToken = (await reviewerLogin.json() as { token: string }).token;
  const reviewerPasswordChange = await call('/api/auth/change-password', {
    currentPassword: reviewerCreated.issuedCredentials.temporaryPassword,
    newPassword: 'ReviewerSafe123!',
  }, reviewerToken);
  assert.equal(reviewerPasswordChange.status, 200, await reviewerPasswordChange.clone().text());
  const reviewerSessionToken = (await reviewerPasswordChange.json() as { token: string }).token;
  const otherLogin = await call('/api/auth/login', {
    loginId: otherCreated.issuedCredentials.loginId,
    password: otherCreated.issuedCredentials.temporaryPassword,
  });
  const otherToken = (await otherLogin.json() as { token: string }).token;
  const otherPasswordChange = await call('/api/auth/change-password', {
    currentPassword: otherCreated.issuedCredentials.temporaryPassword,
    newPassword: 'OtherSafePass123!',
  }, otherToken);
  assert.equal(otherPasswordChange.status, 200, await otherPasswordChange.clone().text());
  const otherSessionToken = (await otherPasswordChange.json() as { token: string }).token;

  const grant = await call(`/api/documents/${created.id}/access`, {
    memberIds: [reviewerCreated.member.id],
    restrictAccess: true,
  }, token);
  assert.equal(grant.status, 200, await grant.clone().text());
  const dueAt = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const taskResponse = await call(`/api/documents/${created.id}/review`, {
    kind: 'task',
    body: 'Verify the Indonesian translation.',
    assignedTo: reviewerCreated.member.id,
    dueAt,
    mentionedMemberIds: [reviewerCreated.member.id],
  }, token);
  assert.equal(taskResponse.status, 201, await taskResponse.clone().text());
  const task = (await taskResponse.json() as { item: { id: string; dueAt: string; assignedTo: string } }).item;
  assert.equal(task.dueAt, dueAt);
  assert.equal(task.assignedTo, reviewerCreated.member.id);
  const reviewerReviews = await call(`/api/documents/${created.id}/review`, undefined, reviewerSessionToken, 'GET');
  assert.equal(reviewerReviews.status, 200);
  assert.equal((await reviewerReviews.json() as { items: { id: string }[] }).items[0].id, task.id);
  const otherReviews = await call(`/api/documents/${created.id}/review`, undefined, otherSessionToken, 'GET');
  assert.equal(otherReviews.status, 403);
  const reviewerNotifications = await call('/api/notifications', undefined, reviewerSessionToken, 'GET');
  const notifications = (await reviewerNotifications.json() as { notifications: { id: string; kind: string }[] }).notifications;
  assert.equal(notifications[0]?.kind, 'review_assigned');
  const markRead = await call(`/api/notifications/${notifications[0].id}/read`, {}, reviewerSessionToken);
  assert.equal(markRead.status, 200);

  const approverResponse = await call('/api/members', {
    loginId: 'approval-only',
    fullName: 'Approval Only',
    email: 'approval-only@example.test',
    phone: '',
    organization: 'KCN',
    branchCode: 'HQ',
    branchName: 'Headquarters',
    title: 'Approver',
    role: 'approver',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: false,
  }, token);
  assert.equal(approverResponse.status, 201, await approverResponse.clone().text());
  const approverCreated = await approverResponse.json() as {
    member: { id: string };
    issuedCredentials: { loginId: string; temporaryPassword: string };
  };
  const approverLogin = await call('/api/auth/login', {
    loginId: approverCreated.issuedCredentials.loginId,
    password: approverCreated.issuedCredentials.temporaryPassword,
  });
  const approverInitialToken = (await approverLogin.json() as { token: string }).token;
  const approverPasswordChange = await call('/api/auth/change-password', {
    currentPassword: approverCreated.issuedCredentials.temporaryPassword,
    newPassword: 'ApproverSafePass123!',
  }, approverInitialToken);
  assert.equal(approverPasswordChange.status, 200, await approverPasswordChange.clone().text());
  const approverToken = (await approverPasswordChange.json() as { token: string }).token;

  const deliveryDoc = await call('/api/documents', {
    docNumber: 'KCN-TEST-RECIPIENT',
    defaultLang: 'ko',
    translations: { ko: { title: '수신자 분리 검증', bodyHtml: '<p>본문</p>' } },
    recipientName: 'Recipient Only',
    recipientOrg: 'KCN',
    recipientEmail: 'reviewer-one@example.test',
    recipientMemberIds: [reviewerCreated.member.id],
    status: 'pending_approval',
    approvalSteps: [{
      order: 1,
      roleLabel: '결재',
      approverId: approverCreated.member.id,
      approverName: 'Approval Only',
      status: 'pending',
    }],
  }, token);
  assert.equal(deliveryDoc.status, 201, await deliveryDoc.clone().text());
  const recipientDocument = (await deliveryDoc.json() as { document: { id: string } }).document;
  const approval = await call(`/api/documents/${recipientDocument.id}/approval`, {
    decision: 'approved',
    comment: '',
  }, approverToken);
  assert.equal(approval.status, 200, await approval.clone().text());
  const approvalDocument = (await approval.json() as { document: { verificationToken: string } }).document;
  const verification = await call(`/api/share/${approvalDocument.verificationToken}/access`, {});
  assert.equal(verification.status, 200);
  const verificationPayload = await verification.json() as Record<string, unknown>;
  assert.equal(verificationPayload.verificationOnly, true);
  assert.equal(verificationPayload.docNumber, 'KCN-TEST-RECIPIENT');
  assert.equal('bodyHtml' in verificationPayload, false);
  assert.equal('translations' in verificationPayload, false);
  assert.equal('recipientName' in verificationPayload, false);
  const untrustedPdf = await call(`/api/documents/${recipientDocument.id}/dispatch`, {
    channel: 'email',
    target: 'recipient@example.test',
    pdfBase64: 'JVBERi0=',
  }, token);
  assert.equal(untrustedPdf.status, 503);
  const portalDispatch = await call(`/api/documents/${recipientDocument.id}/dispatch`, {
    channel: 'portal',
    target: 'KCN',
  }, token);
  assert.equal(portalDispatch.status, 200, await portalDispatch.clone().text());

  const recipientNotifications = await call('/api/notifications', undefined, reviewerSessionToken, 'GET');
  const recipientKinds = (await recipientNotifications.json() as {
    notifications: { kind: string; documentId: string }[];
  }).notifications
    .filter((notification) => notification.documentId === recipientDocument.id)
    .map((notification) => notification.kind);
  assert.deepEqual(recipientKinds, ['access_granted']);

  const approverNotifications = await call('/api/notifications', undefined, approverToken, 'GET');
  const approverKinds = (await approverNotifications.json() as {
    notifications: { kind: string; documentId: string }[];
  }).notifications
    .filter((notification) => notification.documentId === recipientDocument.id)
    .map((notification) => notification.kind);
  assert.deepEqual(approverKinds, ['approval_requested']);
  sqlite.close();
});
