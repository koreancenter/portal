import type { ApprovalStep, DispatchRecord, DocumentStatus, MemberRole } from '../types';

export interface ApprovalDecisionInput {
  steps: ApprovalStep[];
  actorId: string;
  actorRole: MemberRole;
  decision: 'approved' | 'rejected';
  comment?: string;
  actedAtIso: string;
}

export interface ApprovalDecisionResult {
  ok: boolean;
  error?: string;
  steps: ApprovalStep[];
  nextDocumentStatus: DocumentStatus;
}

/**
 * Documents may only be edited while in 'draft' or 'rejected' status.
 * Once submitted ('pending_approval'), 'approved', 'sent', 'received', or 'archived',
 * mutations are locked to preserve approval integrity.
 */
export function isDocumentEditable(status: DocumentStatus): boolean {
  return status === 'draft' || status === 'rejected';
}

/**
 * Documents may only be dispatched (email, portal, or share link) once finalized
 * through electronic approval ('approved' or already 'sent').
 */
export function isDocumentDispatchable(status: DocumentStatus): boolean {
  return status === 'approved' || status === 'sent';
}

/**
 * Official red seal (직인) and verification QR code are only rendered on
 * finalized ('approved' or 'sent') official documents.
 */
export function isOfficialSealUnlocked(status?: DocumentStatus): boolean {
  return status === 'approved' || status === 'sent';
}

/**
 * Extracts the canonical QR verification share token from a document's dispatches
 * (falling back to an explicit token when provided).
 */
export function extractVerificationToken(
  dispatches?: DispatchRecord[],
  explicitToken?: string
): string | undefined {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }
  if (!Array.isArray(dispatches) || dispatches.length === 0) {
    return undefined;
  }
  const qrRecord = dispatches.find(
    (d) => d.channel === 'verification_qr' && typeof d.shareToken === 'string' && d.shareToken.trim().length > 0
  );
  return qrRecord?.shareToken?.trim() || undefined;
}

/**
 * Returns the final (highest-order) approved step for verification banners.
 */
export function getFinalApproverStep(steps?: ApprovalStep[]): ApprovalStep | null {
  if (!Array.isArray(steps) || steps.length === 0) return null;
  const approved = [...steps]
    .filter((s) => s.status === 'approved')
    .sort((a, b) => b.order - a.order);
  return approved[0] ?? null;
}

/**
 * Returns the first pending approval step in order, or null if all are completed/rejected.
 */
export function getActiveApprovalStep(steps: ApprovalStep[]): ApprovalStep | null {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  if (sorted.some((s) => s.status === 'rejected')) {
    return null;
  }
  return sorted.find((s) => s.status === 'pending') ?? null;
}

/**
 * Pure state machine for multi-step Korean electronic approval (전자결재).
 */
export function applyApprovalDecision(input: ApprovalDecisionInput): ApprovalDecisionResult {
  const { steps, actorId, actorRole, decision, comment, actedAtIso } = input;
  const sorted = [...steps].sort((a, b) => a.order - b.order);

  if (sorted.length === 0) {
    return {
      ok: false,
      error: 'No approval line configured.',
      steps: sorted,
      nextDocumentStatus: 'draft',
    };
  }

  const active = getActiveApprovalStep(sorted);
  if (!active) {
    const isRejected = sorted.some((s) => s.status === 'rejected');
    return {
      ok: false,
      error: 'Approval workflow is already finalized.',
      steps: sorted,
      nextDocumentStatus: isRejected ? 'rejected' : 'approved',
    };
  }

  const canAct = actorRole === 'admin' || (actorRole === 'approver' && active.approverId === actorId);
  if (!canAct) {
    return {
      ok: false,
      error: 'Current user is not the designated approver for this step.',
      steps: sorted,
      nextDocumentStatus: 'pending_approval',
    };
  }

  if (decision === 'rejected' && (!comment || !comment.trim())) {
    return {
      ok: false,
      error: 'A rejection reason is required.',
      steps: sorted,
      nextDocumentStatus: 'pending_approval',
    };
  }

  const updated = sorted.map((step) =>
    step.order === active.order
      ? {
          ...step,
          status: decision,
          comment: comment?.trim() || undefined,
          actedAt: actedAtIso,
        }
      : step
  );

  if (decision === 'rejected') {
    return {
      ok: true,
      steps: updated,
      nextDocumentStatus: 'rejected',
    };
  }

  const allApproved = updated.every((s) => s.status === 'approved');
  return {
    ok: true,
    steps: updated,
    nextDocumentStatus: allApproved ? 'approved' : 'pending_approval',
  };
}
