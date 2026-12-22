import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';
import { TRANSLATIONS } from '../i18n/translations';
import type { AuthUser, GroupMembership, OfficialDocument } from '../types';
import { canMutateDocument, canWriteGroup } from '../utils/groupPermissions';
import { DocumentDispatchPanel } from './DocumentDispatchPanel';
import { GroupsView } from './GroupsView';

const user: AuthUser = {
  id: 'm1', loginId: 'writer', fullName: 'Writer', role: 'member', branchCode: 'HQ', branchName: 'HQ',
};
const memberships: GroupMembership[] = [
  { memberId: 'm1', groupCode: 'HQ', groupRole: 'author', createdAt: '2026' },
  { memberId: 'm1', groupCode: 'SUB', groupRole: 'viewer', createdAt: '2026' },
];
const doc: OfficialDocument = {
  id: 'doc1', docNumber: 'DOC-1', branchCode: 'HQ', direction: 'outbound', category: 'Notice',
  title: 'Title', senderName: 'Writer', senderOrg: 'Org', recipientName: 'Recipient', recipientOrg: 'Org',
  recipientEmail: 'recipient@example.test', recipientMemberIds: [], ccLine: '', bodyHtml: '<p>Text</p>',
  securityLevel: 'internal', status: 'approved', design: DEFAULT_DOCUMENT_DESIGN, approvalSteps: [],
  attachments: [], dispatches: [], createdBy: 'writer', createdAt: '2026', updatedAt: '2026',
};

test('document write controls use group roles and ownership rather than legacy roles', () => {
  assert.equal(canWriteGroup(user, memberships, 'HQ'), true);
  assert.equal(canWriteGroup(user, memberships, 'SUB'), false);
  assert.equal(canMutateDocument(user, memberships, doc), true);
  assert.equal(canMutateDocument(user, memberships, { ...doc, createdBy: 'someone-else' }), false);
  assert.equal(canMutateDocument(user, memberships, { ...doc, branchCode: 'SUB' }), false);
  assert.equal(canMutateDocument(user, [{ ...memberships[0], groupRole: 'group_admin' }], { ...doc, createdBy: 'another' }), true);
});

test('group creation controls are restricted to super administrators and localized', () => {
  for (const locale of ['ko', 'en', 'id'] as const) {
    const t = TRANSLATIONS[locale];
    const props = {
      t, groups: [{ code: 'HQ', name: 'HQ' }], members: [], maskPii: true,
      groupMemberships: [{ memberId: 'm1', groupCode: 'HQ', groupRole: 'group_admin' as const, createdAt: '2026' }],
      onSaveGroup: async () => {}, onDeleteGroup: async () => {}, onMembershipChange: async () => {},
    };
    const admin = renderToStaticMarkup(<GroupsView {...props} currentUser={{ ...user, role: 'admin' }} />);
    const manager = renderToStaticMarkup(<GroupsView {...props} currentUser={user} />);
    assert.ok(admin.includes(t.members.groupsPageTitle));
    assert.ok(admin.includes(t.members.addGroupBtn));
    assert.ok(admin.includes(t.members.groupAddMembersBtn));
    assert.ok(admin.includes(t.members.groupRoleFilterAll));
    assert.ok(manager.includes('HQ'));
    assert.ok(manager.includes(t.members.groupAddMembersBtn));
    assert.ok(!manager.includes(t.members.addGroupBtn));
    assert.ok(!manager.includes(t.members.groupSettingsHeading));
  }
});

test('email UI explains no attachment and blocks legacy archived PDFs', () => {
  const props = {
    t: TRANSLATIONS.en, document: doc, busy: false, onSetBusy: () => {},
    onDispatch: async () => { throw new Error('not called'); },
    onUploadAttachment: async () => {}, onOpenSharePreview: () => {},
  };
  const normal = renderToStaticMarkup(<DocumentDispatchPanel {...props} />);
  const archived = renderToStaticMarkup(<DocumentDispatchPanel {...props} document={{ ...doc, officialPdfKey: 'old.pdf' }} />);
  assert.ok(normal.includes(TRANSLATIONS.en.documents.emailNoPdfNotice));
  assert.ok(archived.includes(TRANSLATIONS.en.documents.emailArchivedBlocked));
  assert.match(archived, /<button[^>]*disabled=""[^>]*aria-label="Send Email"/);
  assert.doesNotMatch(normal, /Attached PDF/);
});
