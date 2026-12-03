import React, { useState } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { ApprovalStep, OfficialDocument } from '../types';
import { getDocumentStatusLabel } from '../utils/docLabels';

interface DocumentApprovalPanelProps {
  t: TranslationDict;
  document: OfficialDocument;
  activeApprovalStep: ApprovalStep | null;
  canActApproval: boolean;
  busy: boolean;
  actionError: string;
  onSubmitApproval: (decision: 'approved' | 'rejected', comment: string) => Promise<boolean>;
}

export const DocumentApprovalPanel: React.FC<DocumentApprovalPanelProps> = ({
  t,
  document,
  activeApprovalStep,
  canActApproval,
  busy,
  actionError,
  onSubmitApproval,
}) => {
  const [approvalComment, setApprovalComment] = useState('');

  const handleDecision = async (decision: 'approved' | 'rejected') => {
    const ok = await onSubmitApproval(decision, approvalComment);
    if (ok) {
      setApprovalComment('');
    }
  };

  return (
    <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-5">
      <div className="flex items-center justify-between border-b border-[var(--kcn-border-strong)] pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
            {t.documents.approvalTitle}
          </h2>
          <p className="text-sm font-mono text-[var(--kcn-text-muted)] mt-1">
            {document.docNumber} · {getDocumentStatusLabel(document.status, t)}
          </p>
        </div>
      </div>

      {document.approvalSteps.length === 0 ? (
        <p className="text-sm text-[var(--kcn-text-muted)]">{t.common.empty}</p>
      ) : (
        <ol className="divide-y divide-[var(--kcn-border)] border border-[var(--kcn-border-strong)] rounded-lg overflow-hidden">
          {document.approvalSteps.map((step) => (
            <li
              key={step.order}
              className="p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="text-[15px] font-semibold text-[var(--kcn-text)]">
                  <span className="font-mono text-xs text-[var(--kcn-text-muted)] mr-2">
                    0{step.order}.
                  </span>
                  {step.roleLabel} — {step.approverName}
                </div>
                {step.comment && (
                  <p className="mt-1 text-sm text-[var(--kcn-text-muted)]">{step.comment}</p>
                )}
              </div>
              <div className="text-right text-sm font-mono tabular-nums">
                <div
                  className={
                    step.status === 'approved'
                      ? 'text-[var(--kcn-ok)] font-semibold'
                      : step.status === 'rejected'
                      ? 'text-[var(--kcn-danger)] font-semibold'
                      : 'text-[var(--kcn-warn)] font-semibold'
                  }
                >
                  {step.status === 'approved'
                    ? t.documents.statusApproved
                    : step.status === 'rejected'
                    ? t.documents.statusRejected
                    : t.documents.statusPending}
                </div>
                {step.actedAt && (
                  <div className="text-xs text-[var(--kcn-text-subtle)] mt-0.5">
                    {step.actedAt.slice(0, 16).replace('T', ' ')}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {canActApproval && activeApprovalStep && (
        <div className="space-y-3.5 pt-4 border-t border-[var(--kcn-border-strong)]">
          <label
            htmlFor="approval-comment"
            className="block text-sm font-semibold text-[var(--kcn-text)]"
          >
            {activeApprovalStep.roleLabel} ({activeApprovalStep.approverName})
          </label>
          <input
            id="approval-comment"
            type="text"
            value={approvalComment}
            onChange={(e) => setApprovalComment(e.target.value)}
            placeholder={t.documents.commentPlaceholder}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
          {actionError && (
            <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
              {actionError}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDecision('approved')}
              className="rounded-lg bg-[var(--kcn-accent)] px-5 py-2.5 text-sm font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.documents.approveBtn}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleDecision('rejected')}
              className="rounded-lg border border-[var(--kcn-danger)] px-5 py-2.5 text-sm font-semibold text-[var(--kcn-danger)] hover:bg-[var(--kcn-danger)]/10 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.documents.rejectBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
