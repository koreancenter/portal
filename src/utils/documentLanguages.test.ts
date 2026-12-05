import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocumentContent, getDocumentLanguages, languagesForSave, parseDocumentLanguages } from './documentLanguages';
import { computeDraftFingerprint, type ComposerDraftSnapshot } from './autosave';
import { DEFAULT_DOCUMENT_DESIGN } from '../data/seedData';

test('legacy documents fall back to Korean and missing languages fall back to the default', () => {
  const legacy = { title: '기존 제목', bodyHtml: '<p>기존 본문</p>' };
  assert.deepEqual(getDocumentLanguages(legacy), {
    defaultLang: 'ko', translations: { ko: legacy },
  });
  assert.deepEqual(getDocumentContent(legacy, 'id'), legacy);
  const multilingual = {
    ...legacy,
    defaultLang: 'en' as const,
    translations: { en: { title: 'English', bodyHtml: '<p>Original</p>' }, id: { title: 'Indonesia', bodyHtml: '<p>Isi</p>' } },
  };
  assert.deepEqual(getDocumentContent(multilingual, 'ko'), multilingual.translations.en);
  assert.deepEqual(getDocumentContent(multilingual, 'id'), multilingual.translations.id);
});

test('saving validates language pairs and retains other languages for legacy clients', () => {
  const previous = {
    title: '제목', bodyHtml: '<p>원본</p>', defaultLang: 'ko' as const,
    translations: { ko: { title: '제목', bodyHtml: '<p>원본</p>' }, en: { title: 'Title', bodyHtml: '<p>Body</p>' } },
  };
  const saved = languagesForSave({ title: '수정', bodyHtml: '<p>수정</p>' }, previous);
  assert.deepEqual(saved.translations.en, previous.translations.en);
  assert.equal(saved.translations.ko?.title, '수정');
  assert.throws(() => parseDocumentLanguages({ en: { title: ' ', bodyHtml: '' } }, 'en'));
  assert.throws(() => parseDocumentLanguages({ en: { title: 'Title', bodyHtml: '' } }, 'ko'));
  assert.throws(() => parseDocumentLanguages({ fr: { title: 'Title', bodyHtml: '' } }, 'ko'));
});

test('autosave detects edits to non-default language content', () => {
  const snapshot: ComposerDraftSnapshot = {
    docNumber: 'KCN-1', branchCode: 'HQ', category: '', securityLevel: 'internal',
    title: '제목', bodyHtml: '<p>원본</p>', defaultLang: 'ko',
    translations: { ko: { title: '제목', bodyHtml: '<p>원본</p>' }, en: { title: 'Title', bodyHtml: '<p>Body</p>' } },
    senderOrg: '', senderName: '', recipientOrg: '', recipientName: '', recipientEmail: '',
    recipientMemberIds: [], ccLine: '',
    tags: [], design: DEFAULT_DOCUMENT_DESIGN, selectedApproverIds: [],
  };
  const edited = structuredClone(snapshot);
  edited.translations!.en!.bodyHtml = '<p>Edited</p>';
  assert.notEqual(computeDraftFingerprint(snapshot), computeDraftFingerprint(edited));
});
