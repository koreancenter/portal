import React, { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../lib/apiClient';
import type {
  AuthUser,
  DocumentReviewItem,
  GroupMembership,
  Member,
  OfficialDocument,
  ReviewItemKind,
  ReviewItemStatus,
} from '../types';
import type { TranslationDict } from '../i18n/translations';

interface DocumentReviewPanelProps {
  t: TranslationDict;
  document: OfficialDocument;
  currentUser: AuthUser;
  groupMemberships: GroupMembership[];
  members: Member[];
  onDocumentAccessChanged: (document: OfficialDocument) => void;
  onRefreshNotifications: () => Promise<void>;
}

function statusLabel(status: ReviewItemStatus, t: TranslationDict): string {
  switch (status) {
    case 'resolved':
      return t.documents.reviewResolved;
    case 'accepted':
      return t.documents.reviewAccepted;
    case 'rejected':
      return t.documents.reviewRejected;
    default:
      return t.documents.reviewOpen;
  }
}

export const DocumentReviewPanel: React.FC<DocumentReviewPanelProps> = ({
  t,
  document,
  currentUser,
  groupMemberships,
  members,
  onDocumentAccessChanged,
  onRefreshNotifications,
}) => {
  const [items, setItems] = useState<DocumentReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<ReviewItemKind>('comment');
  const [body, setBody] = useState('');
  const [anchorText, setAnchorText] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [mentionedMemberIds, setMentionedMemberIds] = useState<string[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [accessMemberIds, setAccessMemberIds] = useState<string[]>(document.accessMemberIds ?? []);
  const [restrictAccess, setRestrictAccess] = useState(document.accessMode === 'restricted');
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessFeedback, setAccessFeedback] = useState('');
  const [reviewerIds, setReviewerIds] = useState<string[]>([]);
  const [reviewersError, setReviewersError] = useState('');

  const activeMembers = useMemo(
    () => members.filter((member) => member.status === 'active' && member.id !== currentUser.id),
    [members, currentUser.id]
  );
  const membersWithDocumentAccess = useMemo(
    () => activeMembers.filter((member) =>
      member.role === 'admin' ||
      document.accessMemberIds?.includes(member.id) ||
      document.approvalSteps.some((step) => step.approverId === member.id) ||
      document.recipientMemberIds?.includes(member.id) ||
      (document.accessMode !== 'restricted' && (document.securityLevel === 'public' || document.securityLevel === 'internal'))
    ),
    [activeMembers, document]
  );
  const isDocumentOwner = currentUser.role === 'admin' || document.createdBy === currentUser.loginId;
  const canReview = currentUser.role === 'admin' || groupMemberships.some((membership) =>
    membership.groupCode === document.branchCode && membership.groupRole !== 'viewer');
  const mayAddReview = canReview && ['draft', 'pending_approval', 'rejected'].includes(document.status);
  const canManageAccess = currentUser.role === 'admin' || groupMemberships.some((membership) =>
    membership.groupCode === document.branchCode &&
    (membership.groupRole === 'group_admin' ||
      (membership.groupRole === 'author' && document.createdBy === currentUser.loginId)));
  const taskAssignees = membersWithDocumentAccess.filter((member) => reviewerIds.includes(member.id));
  const rootItems = useMemo(() => items.filter((item) => !item.parentItemId), [items]);

  useEffect(() => {
    if (!canReview) return;
    let active = true;
    setReviewerIds([]);
    setReviewersError('');
    apiClient.listGroupApprovers(document.branchCode).then(({ reviewerIds: ids }) => {
      if (active) setReviewerIds(ids);
    }).catch((cause) => {
      if (active) setReviewersError(cause instanceof Error ? cause.message : t.composer.approversLoadError);
    });
    return () => { active = false; };
  }, [canReview, document.branchCode, t.composer.approversLoadError]);

  const refreshItems = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiClient.listDocumentReviewItems(document.id);
      setItems(result.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to load document review.');
    } finally {
      setLoading(false);
    }
  };

  const refreshInbox = async () => {
    try {
      await onRefreshNotifications();
    } catch (cause) {
      setError(cause instanceof Error
        ? `Review saved, but notifications could not be refreshed: ${cause.message}`
        : 'Review saved, but notifications could not be refreshed.');
    }
  };

  useEffect(() => {
    setAccessMemberIds(document.accessMemberIds ?? []);
    setRestrictAccess(document.accessMode === 'restricted');
    setAccessFeedback('');
    void refreshItems();
  }, [document.id]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    setError('');
    try {
      await apiClient.createDocumentReviewItem(document.id, {
        kind,
        body: body.trim(),
        anchorText: anchorText.trim() || undefined,
        assignedTo: kind === 'task' ? assignedTo || undefined : undefined,
        dueAt: kind === 'task' ? dueAt || undefined : undefined,
        mentionedMemberIds,
      });
      setBody('');
      setAnchorText('');
      setAssignedTo('');
      setDueAt('');
      setMentionedMemberIds([]);
      await refreshItems();
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to post review item.');
    } finally {
      setSaving(false);
    }
  };

  const handleReply = async (parentItemId: string) => {
    const reply = (replyDrafts[parentItemId] ?? '').trim();
    if (!reply) return;
    setSaving(true);
    setError('');
    try {
      await apiClient.createDocumentReviewItem(document.id, {
        kind: 'reply',
        parentItemId,
        body: reply,
      });
      setReplyDrafts((previous) => ({ ...previous, [parentItemId]: '' }));
      await refreshItems();
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to post reply.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewAction = async (
    itemId: string,
    action: 'resolve' | 'accept' | 'reject'
  ) => {
    setSaving(true);
    setError('');
    try {
      await apiClient.updateDocumentReviewItem(document.id, itemId, action);
      await refreshItems();
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to update review item.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccess = async () => {
    setAccessSaving(true);
    setAccessFeedback('');
    setError('');
    try {
      const result = await apiClient.setDocumentAccess(document.id, accessMemberIds, restrictAccess);
      onDocumentAccessChanged(result.document);
      setAccessFeedback(t.documents.reviewAccessSaved);
      await refreshInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to save document access.');
    } finally {
      setAccessSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--kcn-text)]">{t.documents.reviewTitle}</h2>
          <p className="mt-1 text-sm text-[var(--kcn-text-muted)]">{t.documents.reviewDescription}</p>
        </div>

        {mayAddReview && (
          <form onSubmit={handleCreate} className="space-y-3 border-t border-[var(--kcn-border)] pt-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-[var(--kcn-text)]">
                {t.documents.reviewTab}
                <select
                  value={kind}
                  onChange={(event) => setKind(event.target.value as ReviewItemKind)}
                  className="mt-1 block w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 font-normal"
                >
                  <option value="comment">{t.documents.reviewComment}</option>
                  {currentUser.role !== 'member' && (
                    <>
                      <option value="suggestion">{t.documents.reviewSuggestion}</option>
                      <option value="task">{t.documents.reviewTask}</option>
                    </>
                  )}
                </select>
              </label>
              <label className="text-sm font-semibold text-[var(--kcn-text)]">
                {t.documents.reviewQuote}
                <span className="mt-1 flex gap-2">
                  <input
                    value={anchorText}
                    onChange={(event) => setAnchorText(event.target.value)}
                    maxLength={500}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 font-normal"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const selected = window.getSelection()?.toString().trim();
                      if (selected) setAnchorText(selected.slice(0, 500));
                    }}
                    className="rounded-lg border border-[var(--kcn-border-strong)] px-3 text-xs hover:border-[var(--kcn-accent)]"
                  >
                    {t.documents.reviewUseSelection}
                  </button>
                </span>
              </label>
            </div>
            <label className="block text-sm font-semibold text-[var(--kcn-text)]">
              {t.documents.reviewBody}
              <textarea
                required
                value={body}
                onChange={(event) => setBody(event.target.value)}
                maxLength={4000}
                rows={3}
                className="mt-1 block w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 font-normal"
              />
            </label>

            {kind === 'task' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold text-[var(--kcn-text)]">
                  {t.documents.reviewAssign}
                  <select
                    required
                    value={assignedTo}
                    onChange={(event) => setAssignedTo(event.target.value)}
                    className="mt-1 block w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 font-normal"
                  >
                    <option value="">—</option>
                    {taskAssignees.map((member) => (
                      <option key={member.id} value={member.id}>{member.fullName}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold text-[var(--kcn-text)]">
                  {t.documents.reviewDue}
                  <input
                    type="date"
                    value={dueAt}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(event) => setDueAt(event.target.value)}
                    className="mt-1 block w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 font-normal"
                  />
                </label>
              </div>
            )}

            <label className="block text-sm font-semibold text-[var(--kcn-text)]">
              {t.documents.reviewMention}
              <select
                multiple
                value={mentionedMemberIds}
                onChange={(event) => setMentionedMemberIds(
                  Array.from(event.currentTarget.selectedOptions, (option) => option.value)
                )}
                className="mt-1 block min-h-24 w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2 font-normal"
              >
                {membersWithDocumentAccess.map((member) => (
                  <option key={member.id} value={member.id}>{member.fullName} · {member.branchCode}</option>
                ))}
              </select>
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !body.trim()}
                className="rounded-lg bg-[var(--kcn-accent)] px-4 py-2.5 text-sm font-bold text-[var(--kcn-accent-fg)] disabled:opacity-50"
              >
                {t.documents.reviewPost}
              </button>
            </div>
          </form>
        )}

        {reviewersError && <p role="alert" className="text-sm text-[var(--kcn-danger)]">{reviewersError}</p>}
        {error && <p role="alert" className="text-sm text-[var(--kcn-danger)]">{error}</p>}
        {loading ? (
          <p className="text-sm text-[var(--kcn-text-muted)]">{t.documents.reviewLoading}</p>
        ) : rootItems.length === 0 ? (
          <p className="text-sm text-[var(--kcn-text-muted)]">{t.documents.reviewEmpty}</p>
        ) : (
          <div className="space-y-3">
            {rootItems.map((item) => {
              const replies = items.filter((reply) => reply.parentItemId === item.id);
              const assignedMember = members.find((member) => member.id === item.assignedTo);
              const author = members.find((member) => member.id === item.createdBy);
              const mayResolve = canReview && (isDocumentOwner || item.createdBy === currentUser.id || item.assignedTo === currentUser.id);
              return (
                <article key={item.id} className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[var(--kcn-text-muted)]">
                      <span className="rounded-full bg-[var(--kcn-accent-soft)] px-2 py-1 font-semibold text-[var(--kcn-accent)]">
                        {item.kind === 'suggestion' ? t.documents.reviewSuggestion : item.kind === 'task' ? t.documents.reviewTask : t.documents.reviewComment}
                      </span>
                      <span>{author?.fullName ?? item.createdBy}</span>
                      <span aria-hidden="true">·</span>
                      <span>{statusLabel(item.status, t)}</span>
                    </div>
                    {assignedMember && <span className="text-[var(--kcn-text-muted)]">{t.documents.reviewAssign}: {assignedMember.fullName}</span>}
                  </div>
                  {item.anchorText && (
                    <blockquote className="border-l-2 border-[var(--kcn-accent)] pl-3 text-sm italic text-[var(--kcn-text-muted)]">
                      “{item.anchorText}”
                    </blockquote>
                  )}
                  <p className="whitespace-pre-wrap text-sm text-[var(--kcn-text)]">{item.body}</p>
                  {item.dueAt && (
                    <p className="text-xs text-[var(--kcn-text-muted)]">{t.documents.reviewDue}: {item.dueAt.slice(0, 10)}</p>
                  )}
                  {item.mentionedMemberIds.length > 0 && (
                    <p className="text-xs text-[var(--kcn-text-muted)]">
                      {item.mentionedMemberIds.map((id) => `@${members.find((member) => member.id === id)?.fullName ?? id}`).join(' · ')}
                    </p>
                  )}
                  {item.status === 'open' && canReview && (
                    <div className="flex flex-wrap gap-2">
                      {mayResolve && (
                        item.kind === 'suggestion' && isDocumentOwner ? (
                          <>
                            <button type="button" disabled={saving} onClick={() => void handleReviewAction(item.id, 'accept')} className="rounded-md border border-[var(--kcn-ok)] px-3 py-1.5 text-xs text-[var(--kcn-ok)] disabled:opacity-50">{t.documents.reviewAccept}</button>
                            <button type="button" disabled={saving} onClick={() => void handleReviewAction(item.id, 'reject')} className="rounded-md border border-[var(--kcn-danger)] px-3 py-1.5 text-xs text-[var(--kcn-danger)] disabled:opacity-50">{t.documents.reviewReject}</button>
                          </>
                        ) : (
                          <button type="button" disabled={saving} onClick={() => void handleReviewAction(item.id, 'resolve')} className="rounded-md border border-[var(--kcn-border-strong)] px-3 py-1.5 text-xs text-[var(--kcn-text)] disabled:opacity-50">{t.documents.reviewResolve}</button>
                        )
                      )}
                    </div>
                  )}
                  {replies.map((reply) => (
                    <div key={reply.id} className="ml-3 border-l border-[var(--kcn-border-strong)] pl-3">
                      <div className="text-xs text-[var(--kcn-text-muted)]">{members.find((member) => member.id === reply.createdBy)?.fullName ?? reply.createdBy}</div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--kcn-text)]">{reply.body}</p>
                    </div>
                  ))}
                  {item.status === 'open' && mayAddReview && (
                    <div className="flex gap-2 border-t border-[var(--kcn-border)] pt-3">
                      <input
                        value={replyDrafts[item.id] ?? ''}
                        onChange={(event) => setReplyDrafts((previous) => ({ ...previous, [item.id]: event.target.value }))}
                        placeholder={t.documents.reviewReplyPlaceholder}
                        className="min-w-0 flex-1 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm"
                      />
                      <button type="button" disabled={saving || !(replyDrafts[item.id] ?? '').trim()} onClick={() => void handleReply(item.id)} className="rounded-md border border-[var(--kcn-border-strong)] px-3 py-2 text-sm disabled:opacity-50">{t.documents.reviewReply}</button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {canManageAccess && (
        <section className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[var(--kcn-text)]">{t.documents.reviewAccessTitle}</h2>
            <p className="mt-1 text-sm text-[var(--kcn-text-muted)]">{t.documents.reviewAccessHelp}</p>
          </div>
          <label className="flex items-start gap-2 text-sm text-[var(--kcn-text)]">
            <input
              type="checkbox"
              checked={restrictAccess}
              onChange={(event) => setRestrictAccess(event.target.checked)}
              className="mt-1 accent-[var(--kcn-accent)]"
            />
            <span>{t.documents.reviewRestrictAccess}</span>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {activeMembers.map((member) => (
              <label key={member.id} className="flex items-center gap-2 text-sm text-[var(--kcn-text)]">
                <input
                  type="checkbox"
                  checked={accessMemberIds.includes(member.id)}
                  onChange={() => setAccessMemberIds((previous) =>
                    previous.includes(member.id)
                      ? previous.filter((id) => id !== member.id)
                      : [...previous, member.id]
                  )}
                  className="accent-[var(--kcn-accent)]"
                />
                <span>{member.fullName} · {member.branchCode}</span>
              </label>
            ))}
          </div>
          {accessFeedback && <p role="status" className="text-sm text-[var(--kcn-ok)]">{accessFeedback}</p>}
          <div className="flex justify-end">
            <button type="button" disabled={accessSaving} onClick={() => void handleSaveAccess()} className="rounded-lg border border-[var(--kcn-border-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--kcn-text)] disabled:opacity-50">
              {t.documents.reviewAccessSave}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
