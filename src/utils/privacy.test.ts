import test from 'node:test';
import assert from 'node:assert/strict';
import {
  maskEmail,
  maskPhone,
  maskName,
  evaluateMemberPrivacyCompliance,
  anonymizeMemberRecord,
  generateMemberLoginId,
} from './privacy';
import type { Member } from '../types';

test('PII masking protects email, phone, and names cleanly', () => {
  assert.equal(maskEmail('minsu.kim@koreancenter.net'), 'mi***@koreancenter.net');
  assert.equal(maskPhone('+82-10-4821-9034'), '+82-****-**34');
  assert.equal(maskPhone('+62-812-3456-7890'), '+62-****-**90');
  assert.equal(maskName('김민수'), '김*수');
  assert.equal(maskName('Budi Santoso'), 'Bu** Sa****');
});

test('K-PIPA and Indonesia UU PDP compliance evaluation checks jurisdiction & cross-border consent', () => {
  const okId = evaluateMemberPrivacyCompliance({
    jurisdiction: 'ID',
    consentPipa: false,
    consentUuPdp: true,
    consentCrossBorder: true,
  });
  assert.equal(okId.compliant, true);

  const missingGlobal = evaluateMemberPrivacyCompliance({
    jurisdiction: 'GLOBAL',
    consentPipa: true,
    consentUuPdp: false,
    consentCrossBorder: false,
  });
  assert.equal(missingGlobal.compliant, false);
  assert.deepEqual(missingGlobal.missingFlags, ['ID_UU_PDP', 'CROSS_BORDER_KR_ID']);
});

test('anonymizeMemberRecord strips PII while preserving audit ID', () => {
  const sample: Member = {
    id: 'mem-1001',
    loginId: 'kcn-hq-001',
    fullName: '김민수',
    email: 'minsu@koreancenter.net',
    phone: '+82-10-1234-5678',
    organization: '한국센터 서울본부',
    branchCode: 'HQ',
    branchName: '서울 본부',
    title: '사무국장',
    role: 'approver',
    status: 'active',
    jurisdiction: 'KR',
    consentPipa: true,
    consentUuPdp: true,
    consentCrossBorder: true,
    consentRecordedAt: '2026-01-10T00:00:00Z',
    retentionUntil: '2029-01-10',
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
  };

  const erased = anonymizeMemberRecord(sample, '2026-11-26T00:00:00Z');
  assert.equal(erased.status, 'anonymized');
  assert.equal(erased.phone, '');
  assert.ok(!erased.email.includes('minsu'));
  assert.equal(erased.id, 'mem-1001');
});

test('generateMemberLoginId creates sequential branch-scoped login IDs', () => {
  assert.equal(
    generateMemberLoginId('JKT', ['kcn-jkt-001', 'kcn-jkt-004', 'kcn-hq-002']),
    'kcn-jkt-005'
  );
});
