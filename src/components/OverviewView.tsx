import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FileText,
  KeyRound,
  Palette,
  PenTool,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  Announcement,
  AnnouncementInput,
  AuthUser,
  DocumentTemplate,
  GroupMembership,
  Member,
  MemberGroup,
  MemberRole,
  OfficialDocument,
  PrivacyAuditEntry,
  UserNotification,
} from '../types';
import { getDocumentStatusLabel } from '../utils/docLabels';
import { canMutateDocument } from '../utils/groupPermissions';
import { AnnouncementsPanel } from './AnnouncementsPanel';
import type { WorkspaceTab } from './WorkspaceSidebar';

interface OverviewViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  groupMemberships: GroupMembership[];
  members: Member[];
  documents: OfficialDocument[];
  templates: DocumentTemplate[];
  auditLogs: PrivacyAuditEntry[];
  notifications: UserNotification[];
  announcements: Announcement[];
  groups: MemberGroup[];
  onOpenDocument: (docId: string) => void;
  onMarkNotificationRead: (notificationId: string) => Promise<void>;
  onSaveAnnouncement: (input: AnnouncementInput & { id?: string }) => Promise<Announcement>;
  onDeleteAnnouncement: (announcementId: string) => Promise<void>;
  onMarkAnnouncementRead: (announcementId: string) => Promise<void>;
  onEditDocument: (doc: OfficialDocument) => void;
  onUseTemplate: (tpl: DocumentTemplate) => void;
  onOpenChangePassword: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function isWithinLast7Days(iso?: string): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= SEVEN_DAYS_MS;
}

function getNextPendingStep(doc: OfficialDocument) {
  if (doc.status !== 'pending_approval') return undefined;
  return [...doc.approvalSteps]
    .sort((a, b) => a.order - b.order)
    .find((step) => step.status === 'pending');
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  t,
  currentUser,
  groupMemberships,
  members,
  documents,
  templates,
  auditLogs,
  notifications,
  announcements,
  groups,
  onOpenDocument,
  onMarkNotificationRead,
  onSaveAnnouncement,
  onDeleteAnnouncement,
  onMarkAnnouncementRead,
  onEditDocument,
  onUseTemplate,
  onOpenChangePassword,
  onNavigate,
}) => {
  const role: MemberRole = currentUser.role === 'admin' ? 'admin' :
    groupMemberships.some((membership) => membership.groupRole === 'author' || membership.groupRole === 'group_admin')
      ? 'author' : groupMemberships.some((membership) => membership.groupRole === 'approver') ? 'approver' : 'member';
  const [notificationError, setNotificationError] = useState('');
  const markNotificationRead = async (notificationId: string) => {
    setNotificationError('');
    try {
      await onMarkNotificationRead(notificationId);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Failed to mark notification as read.');
    }
  };
  const notificationLabel = (notification: UserNotification) => {
    switch (notification.kind) {
      case 'review_assigned':
        return t.overview.notificationReviewAssigned;
      case 'mentioned':
        return t.overview.notificationMentioned;
      case 'review_reply':
        return t.overview.notificationReply;
      case 'approval_requested':
        return t.overview.notificationApprovalRequested;
      case 'approval_updated':
        return t.overview.notificationApprovalUpdated;
      case 'access_granted':
        return t.overview.notificationAccessGranted;
    }
  };

  const roleLabel = (r: MemberRole) => {
    if (r === 'admin') return t.members.roleAdmin;
    if (r === 'approver') return t.members.roleApprover;
    if (r === 'author') return t.members.roleAuthor;
    return t.members.roleMember;
  };

  // Shared computations
  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const pendingDocs = useMemo(
    () => documents.filter((d) => d.status === 'pending_approval'),
    [documents]
  );

  // Admin computations
  const recentAuditCount7d = useMemo(
    () => auditLogs.filter((entry) => isWithinLast7Days(entry.timestamp)).length,
    [auditLogs]
  );

  const branchDistribution = useMemo(() => {
    const map = new Map<string, { code: string; name: string; count: number }>();
    for (const m of activeMembers) {
      const existing = map.get(m.branchCode);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(m.branchCode, { code: m.branchCode, name: m.branchName, count: 1 });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  }, [activeMembers]);

  // Approver computations
  const myTurnApprovals = useMemo(
    () =>
      pendingDocs.filter((doc) => {
        const nextStep = getNextPendingStep(doc);
        return nextStep?.approverId === currentUser.id && groupMemberships.some(
          (membership) => membership.groupCode === doc.branchCode && membership.groupRole === 'approver'
        );
      }),
    [pendingDocs, currentUser.id, groupMemberships]
  );

  const approvedOrSentDocs = useMemo(
    () => documents.filter((d) => d.status === 'approved' || d.status === 'sent'),
    [documents]
  );

  const rejectedDocs = useMemo(
    () => documents.filter((d) => d.status === 'rejected'),
    [documents]
  );

  // Author computations
  const myAuthoredDocs = useMemo(
    () => documents.filter((d) => d.createdBy === currentUser.loginId),
    [documents, currentUser.loginId]
  );

  const myDrafts = useMemo(
    () => myAuthoredDocs.filter((d) => d.status === 'draft'),
    [myAuthoredDocs]
  );

  const myInReview = useMemo(
    () => myAuthoredDocs.filter((d) => d.status === 'pending_approval'),
    [myAuthoredDocs]
  );

  const myRejected = useMemo(
    () => myAuthoredDocs.filter((d) => d.status === 'rejected'),
    [myAuthoredDocs]
  );

  const myReadyToSend = useMemo(
    () => myAuthoredDocs.filter((d) => d.status === 'approved'),
    [myAuthoredDocs]
  );

  const authorActionQueue = useMemo(() => {
    return [...myRejected, ...myDrafts].filter((doc) => canMutateDocument(currentUser, groupMemberships, doc)).sort((a, b) => {
      if (a.status === 'rejected' && b.status !== 'rejected') return -1;
      if (b.status === 'rejected' && a.status !== 'rejected') return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [myRejected, myDrafts, currentUser, groupMemberships]);

  // Member computations
  const inboundDocs = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.direction === 'inbound' ||
          d.status === 'received' ||
          d.recipientMemberIds?.includes(currentUser.id)
      ),
    [documents, currentUser.id]
  );

  const recentWeekDocs = useMemo(
    () => documents.filter((d) => isWithinLast7Days(d.updatedAt || d.createdAt)),
    [documents]
  );

  const myBranchDocs = useMemo(
    () => documents.filter((d) => d.branchCode === currentUser.branchCode),
    [documents, currentUser.branchCode]
  );

  const memberDisplayDocs = useMemo(() => {
    const sorted = [...documents].sort((a, b) => {
      const aDirect = a.recipientMemberIds?.includes(currentUser.id) ? 1 : 0;
      const bDirect = b.recipientMemberIds?.includes(currentUser.id) ? 1 : 0;
      if (aDirect !== bDirect) return bDirect - aDirect;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return sorted.slice(0, 6);
  }, [documents, currentUser.id]);

  // Role-specific Header Content
  const headerTitle =
    role === 'admin'
      ? t.overview.adminTitle
      : role === 'approver'
      ? t.overview.approverTitle
      : role === 'author'
      ? t.overview.authorTitle
      : t.overview.memberTitle;

  const renderMetricStrip = (
    items: Array<{ label: string; value: number; tone?: 'default' | 'warn' | 'danger' | 'accent' }>
  ) => (
    <section
      aria-label="Key metrics"
      className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--kcn-border-strong)] rounded-xl bg-[var(--kcn-surface)] overflow-hidden"
    >
      {items.map((item, idx) => {
        const toneClass =
          item.tone === 'warn'
            ? 'text-[var(--kcn-warn)]'
            : item.tone === 'danger'
            ? 'text-[var(--kcn-danger)]'
            : item.tone === 'accent'
            ? 'text-[var(--kcn-accent)]'
            : 'text-[var(--kcn-text)]';
        const borderClass =
          idx === 0
            ? 'border-b border-r lg:border-b-0'
            : idx === 1
            ? 'border-b lg:border-b-0 lg:border-r'
            : idx === 2
            ? 'border-r'
            : '';
        return (
          <div
            key={item.label}
            className={`p-4 sm:p-6 border-[var(--kcn-border)] ${borderClass}`}
          >
            <div className="text-xs sm:text-sm font-medium text-[var(--kcn-text-muted)]">
              {item.label}
            </div>
            <div
              className={`mt-2 sm:mt-2.5 font-mono text-3xl sm:text-4xl font-bold tabular-nums ${toneClass}`}
            >
              {item.value}
            </div>
          </div>
        );
      })}
    </section>
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Role-Specific Header & Contextual Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 border-b border-[var(--kcn-border)] pb-4 sm:pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--kcn-text)]">
            {headerTitle}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {role === 'admin' && (
            <>
              <button
                type="button"
                aria-label={t.overview.openMembers}
                title={t.overview.openMembers}
                onClick={() => onNavigate('members')}
                className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors shrink-0 cursor-pointer"
              >
                <Users className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t.overview.openComposer}
                title={t.overview.openComposer}
                onClick={() => onNavigate('composer')}
                className="inline-flex items-center justify-center rounded-lg bg-[var(--kcn-accent)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors shrink-0 cursor-pointer"
              >
                <PenTool className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          )}

          {role === 'approver' && (
            <>
              <button
                type="button"
                aria-label={t.overview.openDocuments}
                title={t.overview.openDocuments}
                onClick={() => onNavigate('documents')}
                className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors shrink-0 cursor-pointer"
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          )}

          {role === 'author' && (
            <>
              <button
                type="button"
                aria-label={t.overview.openMembers}
                title={t.overview.openMembers}
                onClick={() => onNavigate('members')}
                className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors shrink-0 cursor-pointer"
              >
                <Users className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t.overview.openDesignStudio}
                title={t.overview.openDesignStudio}
                onClick={() => onNavigate('design')}
                className="inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors shrink-0 cursor-pointer"
              >
                <Palette className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t.overview.openComposer}
                title={t.overview.openComposer}
                onClick={() => onNavigate('composer')}
                className="inline-flex items-center justify-center rounded-lg bg-[var(--kcn-accent)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors shrink-0 cursor-pointer"
              >
                <PenTool className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          )}

          {role === 'member' && (
            <button
              type="button"
              aria-label={t.overview.openDocuments}
              title={t.overview.openDocuments}
              onClick={() => onNavigate('documents')}
              className="inline-flex items-center justify-center rounded-lg bg-[var(--kcn-accent)] w-10 h-10 sm:w-9 sm:h-9 text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors shrink-0 cursor-pointer"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <AnnouncementsPanel
        t={t}
        currentUser={currentUser}
        groupMemberships={groupMemberships}
        groups={groups}
        announcements={announcements}
        onSave={onSaveAnnouncement}
        onDelete={onDeleteAnnouncement}
        onMarkRead={onMarkAnnouncementRead}
      />

      <section aria-label={t.overview.notificationTitle} className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold text-[var(--kcn-text)]">{t.overview.notificationTitle}</h2>
          <span className="rounded-full bg-[var(--kcn-accent-soft)] px-2.5 py-1 text-xs font-mono text-[var(--kcn-accent)]">
            {notifications.filter((notification) => !notification.readAt).length}
          </span>
        </div>
        {notifications.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--kcn-text-muted)]">{t.overview.notificationEmpty}</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--kcn-border)]">
            {notifications.slice(0, 8).map((notification) => {
              const docNumber = documents.find((doc) => doc.id === notification.documentId)?.docNumber;
              return (
                <li key={notification.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(notification.documentId)}
                    className={`min-w-0 flex-1 text-left text-sm hover:text-[var(--kcn-accent)] ${notification.readAt ? 'text-[var(--kcn-text-muted)]' : 'font-semibold text-[var(--kcn-text)]'}`}
                  >
                    <span>{notificationLabel(notification)}</span>
                    {docNumber && <span className="ml-2 font-mono text-xs">{docNumber}</span>}
                    <span className="ml-2 block text-xs font-normal text-[var(--kcn-text-subtle)]">
                      {notification.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </button>
                  {!notification.readAt && (
                    <button
                      type="button"
                      onClick={() => void markNotificationRead(notification.id)}
                      className="rounded-md border border-[var(--kcn-border-strong)] px-2.5 py-1.5 text-xs text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]"
                    >
                      {t.overview.notificationMarkRead}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {notificationError && (
          <p role="alert" className="mt-2 text-sm text-[var(--kcn-danger)]">{notificationError}</p>
        )}
      </section>

      {/* ====================================================================
          ROLE 1: ADMIN OVERVIEW (Operations, Pending Approvals, Branch & Audits)
         ==================================================================== */}
      {role === 'admin' && (
        <>
          {renderMetricStrip([
            { label: t.overview.metricMembers, value: activeMembers.length },
            {
              label: t.overview.metricPendingApprovals,
              value: pendingDocs.length,
              tone: pendingDocs.length > 0 ? 'warn' : 'default',
            },
            { label: t.overview.metricDispatched, value: documents.length },
            { label: t.overview.metricRecentAudits, value: recentAuditCount7d, tone: 'accent' },
          ])}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left: Pending Electronic Approvals + Chapter Member Distribution */}
            <div className="lg:col-span-5 space-y-6">
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.pendingSection}
                  </h2>
                  <span className="font-mono text-sm font-semibold text-[var(--kcn-text-muted)] tabular-nums">
                    {pendingDocs.length}
                  </span>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                  {pendingDocs.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--kcn-text-muted)]">{t.overview.noPending}</p>
                  ) : (
                    pendingDocs.slice(0, 5).map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => onOpenDocument(doc.id)}
                        className="w-full text-left p-4 hover:bg-[var(--kcn-surface-alt)] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-[var(--kcn-text-muted)] font-mono tabular-nums">
                            <span>{doc.docNumber}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--kcn-warn)] font-sans font-semibold">
                              {t.documents.statusPending}
                            </span>
                          </div>
                          <div className="mt-1 text-sm font-semibold text-[var(--kcn-text)] truncate">
                            {doc.title}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--kcn-text-muted)] truncate">
                            {doc.senderName} → {doc.recipientOrg}
                          </div>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-[var(--kcn-text-subtle)] shrink-0 mt-1"
                          aria-hidden="true"
                        />
                      </button>
                    ))
                  )}
                </div>
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.branchSummary}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('members')}
                    className="text-xs font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                  >
                    {t.common.all}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                  {branchDistribution.length === 0 ? (
                    <p className="p-4 text-sm text-[var(--kcn-text-muted)]">{t.common.empty}</p>
                  ) : (
                    branchDistribution.map((b) => (
                      <div
                        key={b.code}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-xs text-[var(--kcn-text-muted)] mr-2">
                            {b.code}
                          </span>
                          <span className="font-medium text-[var(--kcn-text)]">{b.name}</span>
                        </div>
                        <span className="font-mono text-sm font-semibold tabular-nums text-[var(--kcn-text)] shrink-0">
                          {b.count}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* Right: Recent Security & Privacy Audit Log + Recent Official Documents */}
            <div className="lg:col-span-7 space-y-6">
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.auditSection}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                  >
                    {t.overview.viewAllAudits}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                  {auditLogs.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--kcn-text-muted)]">
                      {t.overview.noAuditLogs}
                    </p>
                  ) : (
                    auditLogs.slice(0, 6).map((entry) => (
                      <div
                        key={entry.id}
                        className="px-4 py-3 flex items-start justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--kcn-text-muted)] font-mono">
                            <span className="font-semibold text-[var(--kcn-text)]">
                              {entry.actorLoginId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{entry.action}</span>
                            <span aria-hidden="true">·</span>
                            <span>{entry.jurisdiction}</span>
                          </div>
                          <p className="mt-0.5 text-sm text-[var(--kcn-text)] line-clamp-1">
                            {entry.detail}
                          </p>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[var(--kcn-text-subtle)] whitespace-nowrap shrink-0">
                          {entry.timestamp.slice(5, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.recentSection}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('documents')}
                    className="text-xs font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                  >
                    {t.common.all}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--kcn-border)] text-xs text-[var(--kcn-text-muted)]">
                        <th className="py-3 px-4 font-semibold">{t.composer.docNumber}</th>
                        <th className="py-3 px-4 font-semibold">{t.composer.docTitle}</th>
                        <th className="py-3 px-4 font-semibold text-right">{t.overview.colStatus}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--kcn-border)]">
                      {documents.slice(0, 4).map((doc) => (
                        <tr
                          key={doc.id}
                          className="hover:bg-[var(--kcn-surface-alt)] transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-xs text-[var(--kcn-text-muted)] whitespace-nowrap tabular-nums">
                            {doc.docNumber}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <button
                              type="button"
                              onClick={() => onOpenDocument(doc.id)}
                              className="text-left font-semibold text-[var(--kcn-text)] hover:text-[var(--kcn-accent)] transition-colors line-clamp-1 cursor-pointer"
                            >
                              {doc.title}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right text-xs font-medium whitespace-nowrap text-[var(--kcn-text-muted)]">
                            {getDocumentStatusLabel(doc.status, t)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {/* ====================================================================
          ROLE 2: APPROVER OVERVIEW (My Approval Queue First)
         ==================================================================== */}
      {role === 'approver' && (
        <>
          {renderMetricStrip([
            {
              label: t.overview.metricMyPending,
              value: myTurnApprovals.length,
              tone: myTurnApprovals.length > 0 ? 'warn' : 'default',
            },
            { label: t.overview.metricAllPending, value: pendingDocs.length },
            { label: t.overview.metricApproved, value: approvedOrSentDocs.length, tone: 'accent' },
            {
              label: t.overview.metricRejected,
              value: rejectedDocs.length,
              tone: rejectedDocs.length > 0 ? 'danger' : 'default',
            },
          ])}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left: Documents Waiting for MY Approval Turn */}
            <section className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.overview.myApprovalsSection}
                </h2>
                <span className="font-mono text-sm font-semibold text-[var(--kcn-warn)] tabular-nums">
                  {myTurnApprovals.length}
                </span>
              </div>

              <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                {myTurnApprovals.length === 0 ? (
                  <p className="p-6 text-sm text-[var(--kcn-text-muted)]">
                    {t.overview.noMyPending}
                  </p>
                ) : (
                  myTurnApprovals.map((doc) => {
                    const step = getNextPendingStep(doc);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => onOpenDocument(doc.id)}
                        className="w-full text-left p-5 hover:bg-[var(--kcn-surface-alt)] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-[var(--kcn-text-muted)] font-mono tabular-nums">
                            <span>{doc.docNumber}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--kcn-warn)] font-sans font-semibold">
                              {step?.roleLabel || t.documents.statusPending}
                            </span>
                          </div>
                          <div className="mt-1.5 text-[15px] font-semibold text-[var(--kcn-text)] truncate">
                            {doc.title}
                          </div>
                          <div className="mt-1 text-sm text-[var(--kcn-text-muted)] truncate">
                            {doc.senderName} ({doc.senderOrg}) → {doc.recipientOrg}
                          </div>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-[var(--kcn-accent)] shrink-0 mt-1"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right: Recently Approved & Dispatched Documents */}
            <section className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.overview.recentApprovedSection}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                >
                  {t.common.all}
                </button>
              </div>

              <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--kcn-border)] text-xs text-[var(--kcn-text-muted)]">
                      <th className="py-3.5 px-4 font-semibold">{t.composer.docNumber}</th>
                      <th className="py-3.5 px-4 font-semibold">{t.composer.docTitle}</th>
                      <th className="py-3.5 px-4 font-semibold text-right">{t.overview.colStatus}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--kcn-border)]">
                    {documents.slice(0, 6).map((doc) => (
                      <tr
                        key={doc.id}
                        className="hover:bg-[var(--kcn-surface-alt)] transition-colors"
                      >
                        <td className="py-3.5 px-4 font-mono text-xs text-[var(--kcn-text-muted)] whitespace-nowrap tabular-nums">
                          {doc.docNumber}
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id)}
                            className="text-left font-semibold text-[var(--kcn-text)] hover:text-[var(--kcn-accent)] transition-colors line-clamp-1 cursor-pointer"
                          >
                            {doc.title}
                          </button>
                          <div className="text-xs text-[var(--kcn-text-muted)] truncate mt-0.5">
                            {doc.recipientOrg} · {doc.updatedAt.slice(0, 10)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right text-xs font-medium whitespace-nowrap text-[var(--kcn-text-muted)]">
                          {getDocumentStatusLabel(doc.status, t)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}

      {/* ====================================================================
          ROLE 3: AUTHOR OVERVIEW (Drafts, Rejected Revisions, Quick Templates)
         ==================================================================== */}
      {role === 'author' && (
        <>
          {renderMetricStrip([
            { label: t.overview.metricMyDrafts, value: myDrafts.length },
            { label: t.overview.metricInReview, value: myInReview.length },
            {
              label: t.overview.metricMyRejected,
              value: myRejected.length,
              tone: myRejected.length > 0 ? 'danger' : 'default',
            },
            {
              label: t.overview.metricReadyToSend,
              value: myReadyToSend.length,
              tone: myReadyToSend.length > 0 ? 'accent' : 'default',
            },
          ])}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left: Rejected Revisions & Drafts to Resume Immediately */}
            <section className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.overview.actionNeededSection}
                </h2>
                <span className="font-mono text-sm font-semibold text-[var(--kcn-text-muted)] tabular-nums">
                  {authorActionQueue.length}
                </span>
              </div>

              <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                {authorActionQueue.length === 0 ? (
                  <div className="p-6 space-y-3">
                    <p className="text-sm text-[var(--kcn-text-muted)]">
                      {t.overview.noActionNeeded}
                    </p>
                    <button
                      type="button"
                      aria-label={t.overview.openComposer}
                      title={t.overview.openComposer}
                      onClick={() => onNavigate('composer')}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer"
                    >
                      <PenTool className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  authorActionQueue.slice(0, 6).map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 flex items-center justify-between gap-3 hover:bg-[var(--kcn-surface-alt)] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[var(--kcn-text-muted)]">
                          <span>{doc.docNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-sans font-semibold ${
                              doc.status === 'rejected'
                                ? 'text-[var(--kcn-danger)]'
                                : 'text-[var(--kcn-text-muted)]'
                            }`}
                          >
                            {getDocumentStatusLabel(doc.status, t)}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-[var(--kcn-text)] truncate">
                          {doc.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--kcn-text-muted)] truncate">
                          {doc.recipientOrg} · {doc.updatedAt.slice(0, 10)}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={t.overview.editNow}
                        title={t.overview.editNow}
                        onClick={() => onEditDocument(doc)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-accent)] transition-colors shrink-0 cursor-pointer"
                      >
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Right: Quick Start Templates + My Recent Documents */}
            <div className="lg:col-span-6 space-y-6">
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.quickTemplatesSection}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="text-xs font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                  >
                    {t.common.all}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                  {templates.slice(0, 3).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onUseTemplate(tpl)}
                      className="w-full text-left px-4 py-3.5 hover:bg-[var(--kcn-surface-alt)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--kcn-text-muted)]">
                          {tpl.category}
                        </div>
                        <div className="text-sm font-semibold text-[var(--kcn-text)] truncate mt-0.5">
                          {tpl.name}
                        </div>
                      </div>
                      <ArrowRight
                        className="w-4 h-4 text-[var(--kcn-text-subtle)] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold tracking-tight text-[var(--kcn-text)]">
                    {t.overview.myRecentDocsSection}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('documents')}
                    className="text-xs font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                  >
                    {t.common.all}
                  </button>
                </div>

                <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                  {(myAuthoredDocs.length > 0 ? myAuthoredDocs : documents).slice(0, 5).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="w-full text-left px-4 py-3 hover:bg-[var(--kcn-surface-alt)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--kcn-text)] truncate">
                          {doc.title}
                        </div>
                        <div className="text-xs font-mono text-[var(--kcn-text-muted)] tabular-nums mt-0.5">
                          {doc.docNumber} · {doc.updatedAt.slice(0, 10)}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-[var(--kcn-text-muted)] whitespace-nowrap shrink-0">
                        {getDocumentStatusLabel(doc.status, t)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {/* ====================================================================
          ROLE 4: MEMBER / VIEWER OVERVIEW (Inbox & Account Security)
         ==================================================================== */}
      {role === 'member' && (
        <>
          {renderMetricStrip([
            { label: t.overview.metricViewableDocs, value: documents.length },
            { label: t.overview.metricInboundDocs, value: inboundDocs.length, tone: 'accent' },
            { label: t.overview.metricRecentWeek, value: recentWeekDocs.length },
            { label: t.overview.metricMyBranchDocs, value: myBranchDocs.length },
          ])}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left: Recent Received & Accessible Documents */}
            <section className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.overview.receivedSection}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                >
                  {t.common.all}
                </button>
              </div>

              <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] divide-y divide-[var(--kcn-border)]">
                {memberDisplayDocs.length === 0 ? (
                  <p className="p-6 text-sm text-[var(--kcn-text-muted)]">
                    {t.overview.noReceivedDocs}
                  </p>
                ) : (
                  memberDisplayDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="w-full text-left p-4 hover:bg-[var(--kcn-surface-alt)] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[var(--kcn-text-muted)]">
                          <span>{doc.docNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>{doc.updatedAt.slice(0, 10)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans font-medium">
                            {getDocumentStatusLabel(doc.status, t)}
                          </span>
                        </div>
                        <div className="mt-1 text-[15px] font-semibold text-[var(--kcn-text)] truncate">
                          {doc.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--kcn-text-muted)] truncate">
                          {doc.senderOrg} → {doc.recipientOrg}
                        </div>
                      </div>
                      <ArrowRight
                        className="w-4 h-4 text-[var(--kcn-text-subtle)] shrink-0 mt-1"
                        aria-hidden="true"
                      />
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Right: My Account & Security Summary */}
            <section className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.overview.accountCardTitle}
                </h2>
                <button
                  type="button"
                  aria-label={t.auth.changePasswordBtn}
                  title={t.auth.changePasswordBtn}
                  onClick={onOpenChangePassword}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-accent)] transition-colors cursor-pointer shrink-0"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 space-y-4">
                <dl className="divide-y divide-[var(--kcn-border)] text-sm">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--kcn-text-muted)]">{t.members.fullName}</dt>
                    <dd className="font-semibold text-[var(--kcn-text)]">{currentUser.fullName}</dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--kcn-text-muted)]">{t.overview.accountLoginIdLabel}</dt>
                    <dd className="font-mono text-xs text-[var(--kcn-text)]">{currentUser.loginId}</dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--kcn-text-muted)]">{t.overview.accountBranchLabel}</dt>
                    <dd className="text-[var(--kcn-text)]">
                      <span className="font-mono text-xs text-[var(--kcn-text-muted)] mr-1.5">
                        {currentUser.branchCode}
                      </span>
                      <span>{currentUser.branchName}</span>
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-[var(--kcn-text-muted)]">{t.overview.accountRoleLabel}</dt>
                    <dd className="font-semibold text-[var(--kcn-text)]">{roleLabel(role)}</dd>
                  </div>
                </dl>

                <p className="text-xs leading-relaxed text-[var(--kcn-text-muted)] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-[var(--kcn-ok)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{t.overview.accountReadOnlyHint}</span>
                </p>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Quiet Compliance Summary Line */}
      <section className="border-t border-[var(--kcn-border)] pt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--kcn-text-muted)]">
        <span>{t.overview.complianceSummary}</span>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
          <span>Korea PIPA</span>
          <span aria-hidden="true">·</span>
          <span>Indonesia UU PDP No. 27/2022</span>
          <span aria-hidden="true">·</span>
          <span>Zero Cookies</span>
          <span aria-hidden="true">·</span>
          <span>Local-First IndexedDB + Cloudflare D1/R2</span>
        </div>
      </section>
    </div>
  );
};
