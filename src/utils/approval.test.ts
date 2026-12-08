import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyApprovalDecision,
  extractVerificationToken,
  getActiveApprovalStep,
  getFinalApproverStep,
  isDocumentDispatchable,
  isDocumentEditable,
  isOfficialSealUnlocked,
} from './approval';
import type { ApprovalStep, DispatchRecord } from '../types';

const baseSteps: ApprovalStep[] = [
  { order: 1, roleLabel: '검토', approverId: 'm-rev', approverName: '박지훈', status: 'pending' },
  { order: 2, roleLabel: '결재', approverId: 'm-fin', approverName: '이현우', status: 'pending' },
];

test('electronic approval progresses sequentially and finalizes on last approval', () => {
  assert.equal(getActiveApprovalStep(baseSteps)?.approverId, 'm-rev');

  const unauthorized = applyApprovalDecision({
    steps: baseSteps,
    actorId: 'm-fin',
    actorRole: 'approver',
    decision: 'approved',
    actedAtIso: '2026-11-26T01:00:00Z',
  });
  assert.equal(unauthorized.ok, false);

  const step1 = applyApprovalDecision({
    steps: baseSteps,
    actorId: 'm-rev',
    actorRole: 'approver',
    decision: 'approved',
    comment: '검토 완료',
    actedAtIso: '2026-11-26T01:05:00Z',
  });
  assert.equal(step1.ok, true);
  assert.equal(step1.nextDocumentStatus, 'pending_approval');
  assert.equal(getActiveApprovalStep(step1.steps)?.approverId, 'm-fin');

  const step2 = applyApprovalDecision({
    steps: step1.steps,
    actorId: 'm-fin',
    actorRole: 'approver',
    decision: 'approved',
    comment: '최종 승인',
    actedAtIso: '2026-11-26T01:10:00Z',
  });
  assert.equal(step2.ok, true);
  assert.equal(step2.nextDocumentStatus, 'approved');
  assert.equal(getActiveApprovalStep(step2.steps), null);
  assert.equal(getFinalApproverStep(step2.steps)?.approverName, '이현우');
});

test('electronic approval rejection requires comment and halts workflow', () => {
  const missingComment = applyApprovalDecision({
    steps: baseSteps,
    actorId: 'm-rev',
    actorRole: 'approver',
    decision: 'rejected',
    comment: '   ',
    actedAtIso: '2026-11-26T01:05:00Z',
  });
  assert.equal(missingComment.ok, false);

  const rejected = applyApprovalDecision({
    steps: baseSteps,
    actorId: 'm-rev',
    actorRole: 'approver',
    decision: 'rejected',
    comment: '수신처 기관명 오기 수정 필요',
    actedAtIso: '2026-11-26T01:05:00Z',
  });
  assert.equal(rejected.ok, true);
  assert.equal(rejected.nextDocumentStatus, 'rejected');
  assert.equal(getActiveApprovalStep(rejected.steps), null);
});

test('a designated actor without an approver role cannot make an approval decision', () => {
  for (const role of ['author', 'member'] as const) {
    const result = applyApprovalDecision({
      steps: baseSteps,
      actorId: 'm-rev',
      actorRole: role,
      decision: 'approved',
      actedAtIso: '2026-11-26T01:05:00Z',
    });
    assert.equal(result.ok, false);
  }
});

test('Stage 1 workflow guards lock post-submission edits and gate dispatch & official seal', () => {
  // Editable only when draft or rejected
  assert.equal(isDocumentEditable('draft'), true);
  assert.equal(isDocumentEditable('rejected'), true);
  assert.equal(isDocumentEditable('pending_approval'), false);
  assert.equal(isDocumentEditable('approved'), false);
  assert.equal(isDocumentEditable('sent'), false);
  assert.equal(isDocumentEditable('archived'), false);

  // Dispatchable only when approved or sent
  assert.equal(isDocumentDispatchable('approved'), true);
  assert.equal(isDocumentDispatchable('sent'), true);
  assert.equal(isDocumentDispatchable('draft'), false);
  assert.equal(isDocumentDispatchable('pending_approval'), false);
  assert.equal(isDocumentDispatchable('rejected'), false);

  // Official seal unlocked only when approved or sent
  assert.equal(isOfficialSealUnlocked('approved'), true);
  assert.equal(isOfficialSealUnlocked('sent'), true);
  assert.equal(isOfficialSealUnlocked('draft'), false);
  assert.equal(isOfficialSealUnlocked('pending_approval'), false);
  assert.equal(isOfficialSealUnlocked('rejected'), false);
  assert.equal(isOfficialSealUnlocked(undefined), false);
});

test('extractVerificationToken resolves explicit token or canonical verification_qr dispatch', () => {
  const dispatches: DispatchRecord[] = [
    {
      id: 'disp-1',
      channel: 'share_link',
      target: '#/share/temp-link',
      dispatchedBy: 'kcn-admin',
      dispatchedAt: '2026-12-02T00:00:00Z',
      shareToken: 'temp-link',
      status: 'delivered',
    },
    {
      id: 'disp-qr-1',
      channel: 'verification_qr',
      target: '#/share/canonical-qr-token',
      dispatchedBy: 'kcn-admin',
      dispatchedAt: '2026-12-02T00:00:00Z',
      shareToken: 'canonical-qr-token',
      status: 'delivered',
    },
  ];

  assert.equal(extractVerificationToken(dispatches), 'canonical-qr-token');
  assert.equal(extractVerificationToken(dispatches, 'explicit-token'), 'explicit-token');
  assert.equal(extractVerificationToken([]), undefined);
});
