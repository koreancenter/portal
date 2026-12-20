import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Eye,
  EyeOff,
  FolderCog,
  KeyRound,
  Search,
  ShieldAlert,
  Download,
  Pencil,
  UserPlus,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  AuthUser,
  GroupMembership,
  GroupSettings,
  Jurisdiction,
  Member,
  MemberGroup,
  MemberRole,
  MemberUpdatePayload,
} from '../types';
import { filterMembers } from '../utils/memberSearch';
import { apiClient } from '../lib/apiClient';
import {
  evaluateMemberPrivacyCompliance,
  maskEmail,
  maskName,
  maskPhone,
} from '../utils/privacy';
import { MemberGroupsModal } from './MemberGroupsModal';
import { MemberEditModal } from './MemberEditModal';
import { MemberGroupSelect } from './MemberGroupSelect';
import { Button, PageHeader } from './ui';

interface MembersViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  maskPii: boolean;
  onToggleMaskPii: () => void;
  onCreateMember: (payload: {
    loginId?: string;
    fullName: string;
    email: string;
    phone: string;
    organization: string;
    branchCode: string;
    branchName: string;
    title: string;
    role: MemberRole;
    jurisdiction: Jurisdiction;
    consentPipa: boolean;
    consentUuPdp: boolean;
    consentCrossBorder: boolean;
    issueAccount?: boolean;
  }) => Promise<{ loginId: string; temporaryPassword: string } | null>;
  onIssueAccount: (memberId: string) => Promise<{ loginId: string; temporaryPassword: string } | null>;
  onUpdateMember: (memberId: string, payload: MemberUpdatePayload) => Promise<void>;
  onResetPassword: (memberId: string) => Promise<{ loginId: string; temporaryPassword: string } | null>;
  onAnonymizeMember: (memberId: string) => Promise<void>;
  onExportMemberJson: (member: Member) => void;
  onSaveGroup: (payload: GroupSettings) => Promise<void>;
  onDeleteGroup: (code: string) => Promise<void>;
  onMembershipChange: () => Promise<void>;
}

export const MembersView: React.FC<MembersViewProps> = ({
  t,
  currentUser,
  members,
  groups,
  groupMemberships,
  maskPii,
  onToggleMaskPii,
  onCreateMember,
  onIssueAccount,
  onUpdateMember,
  onResetPassword,
  onAnonymizeMember,
  onExportMemberJson,
  onSaveGroup,
  onDeleteGroup,
  onMembershipChange,
}) => {
  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [manageableMemberIds, setManageableMemberIds] = useState<Set<string>>(new Set());
  const [groupMemberLookupFailed, setGroupMemberLookupFailed] = useState(false);
  const [issuedCreds, setIssuedCreds] = useState<{ loginId: string; temporaryPassword: string } | null>(null);
  const [registeredOnlyName, setRegisteredOnlyName] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [confirmEraseId, setConfirmEraseId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Create Member Form State
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [branchCode, setBranchCode] = useState(() => groups[0]?.code ?? 'HQ');
  const [branchName, setBranchName] = useState(() => groups[0]?.name ?? '서울 본부');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<MemberRole>('member');
  const [consentPipa, setConsentPipa] = useState(true);
  const [consentUuPdp, setConsentUuPdp] = useState(true);
  const [consentCrossBorder, setConsentCrossBorder] = useState(true);
  const [issueAccountOnCreate, setIssueAccountOnCreate] = useState(false);

  const isAdmin = currentUser.role === 'admin';
  const canManageMembers = isAdmin;
  const managedGroups = useMemo(
    () =>
      isAdmin
        ? groups
        : groups.filter((group) =>
            groupMemberships.some(
              (membership) => membership.groupCode === group.code && membership.groupRole === 'group_admin'
            )
          ),
    [groups, groupMemberships, isAdmin]
  );
  const canManageGroups = isAdmin || managedGroups.length > 0;

  useEffect(() => {
    if (isAdmin || managedGroups.length === 0) {
      setManageableMemberIds(new Set());
      setGroupMemberLookupFailed(false);
      return;
    }

    let active = true;
    setGroupMemberLookupFailed(false);
    Promise.all(managedGroups.map((group) => apiClient.listGroupMemberships(group.code)))
      .then((results) => {
        if (active) {
          setManageableMemberIds(new Set(results.flatMap((result) => result.members.map((item) => item.memberId))));
        }
      })
      .catch(() => {
        if (active) {
          setManageableMemberIds(new Set());
          setGroupMemberLookupFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [isAdmin, managedGroups]);

  // Keep selected group synchronized if groups are added, renamed, or deleted
  useEffect(() => {
    if (groups.length === 0) return;
    const matched = groups.find((g) => g.code === branchCode);
    if (matched) {
      if (matched.name !== branchName) setBranchName(matched.name);
    } else {
      setBranchCode(groups[0].code);
      setBranchName(groups[0].name);
    }
  }, [groups, branchCode, branchName]);

  const branches = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const g of groups) {
      if (!seen.has(g.code)) {
        seen.add(g.code);
        ordered.push(g.code);
      }
    }
    const extra = members
      .map((m) => m.branchCode)
      .filter((code) => Boolean(code) && !seen.has(code))
      .sort();
    for (const code of extra) {
      if (!seen.has(code)) {
        seen.add(code);
        ordered.push(code);
      }
    }
    return ordered;
  }, [groups, members]);

  const filtered = useMemo(
    () => filterMembers(members, { query, branchCode: branchFilter }),
    [members, query, branchFilter]
  );

  const isFiltering = query.trim().length > 0 || branchFilter !== 'all';
  const canEditMember = (member: Member) =>
    member.status !== 'anonymized' &&
    (isAdmin || (member.role !== 'admin' && manageableMemberIds.has(member.id)));

  const handleCopy = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleGroupSelect = (code: string) => {
    setBranchCode(code);
    const matched = groups.find((g) => g.code === code);
    if (matched) {
      setBranchName(matched.name);
    }
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!fullName.trim() || !email.trim() || !organization.trim()) {
      setFormError('필수 항목(성명, 소속, 이메일)을 입력해 주세요.');
      return;
    }
    const derivedJurisdiction: Jurisdiction =
      consentPipa && consentUuPdp ? 'GLOBAL' : consentUuPdp ? 'ID' : 'KR';
    setSubmitting(true);
    try {
      const creds = await onCreateMember({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        organization: organization.trim(),
        branchCode,
        branchName: branchName.trim(),
        title: title.trim(),
        role,
        jurisdiction: derivedJurisdiction,
        consentPipa,
        consentUuPdp,
        consentCrossBorder,
        issueAccount: issueAccountOnCreate,
      });
      if (creds) {
        setIssuedCreds(creds);
        setRegisteredOnlyName(null);
      } else {
        setRegisteredOnlyName(fullName.trim());
        setIssuedCreds(null);
      }
      setShowCreateModal(false);
      setFullName('');
      setOrganization('');
      setTitle('');
      setEmail('');
      setPhone('');
      setIssueAccountOnCreate(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create member');
    } finally {
      setSubmitting(false);
    }
  };

  const roleLabel = (r: MemberRole, memberId: string) => {
    if (r === 'admin') return t.members.roleAdmin;
    if (memberId !== currentUser.id) return t.members.roleGroupScoped;
    const labels = {
      group_admin: t.members.groupRoleAdmin,
      approver: t.members.groupRoleApprover,
      author: t.members.groupRoleAuthor,
      viewer: t.members.groupRoleViewer,
    };
    const ownRoles = groupMemberships.map((membership) => `${membership.groupCode}: ${labels[membership.groupRole]}`);
    return ownRoles.length ? ownRoles.join(', ') : t.members.roleGroupScoped;
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      <PageHeader
        title={t.members.title}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              aria-label={maskPii ? t.members.unmaskPii : t.members.maskPii}
              title={maskPii ? t.members.unmaskPii : t.members.maskPii}
              onClick={onToggleMaskPii}
            >
              {maskPii ? <Eye className="w-4 h-4" aria-hidden="true" /> : <EyeOff className="w-4 h-4" aria-hidden="true" />}
              {maskPii ? t.members.unmaskPii : t.members.maskPii}
            </Button>
            {canManageGroups && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setShowGroupsModal(true)}
              >
                <FolderCog className="w-4 h-4" aria-hidden="true" />
                {t.members.manageGroups}
              </Button>
            )}
            {canManageMembers && (
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setShowCreateModal(true)}
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {t.members.addMember}
              </Button>
            )}
          </>
        }
      />

      {/* Registered-only Notice */}
      {registeredOnlyName && (
        <div
          role="status"
          aria-label={t.members.registeredNoticeTitle}
          className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] px-5 py-4 flex items-start justify-between gap-4"
        >
          <div>
            <h2 className="text-sm font-bold text-[var(--kcn-text)]">
              {t.members.registeredNoticeTitle} · {registeredOnlyName}
            </h2>
            <p className="text-sm text-[var(--kcn-text-muted)] mt-1">{t.members.registeredNoticeDesc}</p>
          </div>
          <button
            type="button"
            onClick={() => setRegisteredOnlyName(null)}
            className="text-sm font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer shrink-0"
          >
            {t.common.close}
          </button>
        </div>
      )}

      {/* One-time Issued Credentials Notice */}
      {issuedCreds && (
        <div
          role="region"
          aria-label={t.members.issuedBannerTitle}
          className="rounded-xl border border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[var(--kcn-text)]">{t.members.issuedBannerTitle}</h2>
              <p className="text-sm text-[var(--kcn-text-muted)] mt-1">{t.members.issuedBannerDesc}</p>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCreds(null)}
              className="text-sm font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
            >
              {t.common.close}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-4 py-3">
              <div>
                <div className="text-xs font-medium text-[var(--kcn-text-muted)]">{t.members.generatedId}</div>
                <div className="font-mono text-base font-bold text-[var(--kcn-text)] mt-0.5">{issuedCreds.loginId}</div>
              </div>
              <button
                type="button"
                aria-label={copiedField === 'id' ? t.common.copied : t.common.copy}
                title={copiedField === 'id' ? t.common.copied : t.common.copy}
                onClick={() => handleCopy(issuedCreds.loginId, 'id')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer shrink-0"
              >
                {copiedField === 'id' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-4 py-3">
              <div>
                <div className="text-xs font-medium text-[var(--kcn-text-muted)]">{t.members.generatedPass}</div>
                <div className="font-mono text-base font-bold text-[var(--kcn-text)] mt-0.5">{issuedCreds.temporaryPassword}</div>
              </div>
              <button
                type="button"
                aria-label={copiedField === 'pw' ? t.common.copied : t.common.copy}
                title={copiedField === 'pw' ? t.common.copied : t.common.copy}
                onClick={() => handleCopy(issuedCreds.temporaryPassword, 'pw')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer shrink-0"
              >
                {copiedField === 'pw' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search & Group Filter Row */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="relative w-full sm:flex-1 sm:min-w-[260px]">
            <Search
              className="w-[18px] h-[18px] text-[var(--kcn-text-subtle)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="members-search-input"
              type="text"
              role="searchbox"
              aria-label={t.members.searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  setQuery('');
                }
              }}
              placeholder={t.members.searchPlaceholder}
              className="w-full min-h-[44px] rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] pl-10 pr-10 py-2.5 text-base sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label={t.members.clearSearch}
                onClick={() => setQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-auto flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setBranchFilter('all')}
              className={`min-h-[36px] px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                branchFilter === 'all'
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {t.common.all} ({members.length})
            </button>
            {branches.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setBranchFilter(code)}
                className={`min-h-[36px] px-3 py-1.5 text-sm font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  branchFilter === code
                    ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                    : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        {isFiltering && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--kcn-text-muted)] px-0.5"
          >
            <span className="font-mono tabular-nums">
              {filtered.length} / {members.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setBranchFilter('all');
              }}
              className="text-[var(--kcn-accent)] hover:underline font-semibold cursor-pointer"
            >
              {t.members.resetFilters}
            </button>
          </div>
        )}
        {groupMemberLookupFailed && (
          <p role="alert" className="text-sm text-[var(--kcn-danger)]">
            {t.members.groupMemberLookupError}
          </p>
        )}
      </div>

      {/* Mobile Member Roster Cards (< md) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] py-10 px-5 text-center text-sm text-[var(--kcn-text-muted)] space-y-2.5">
            <p>{isFiltering ? t.members.noSearchMatches : t.common.empty}</p>
            {isFiltering && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setBranchFilter('all');
                }}
                className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
              >
                {t.members.resetFilters}
              </button>
            )}
          </div>
        ) : (
          filtered.map((m) => {
            const privacy = evaluateMemberPrivacyCompliance(m);
            const isAnon = m.status === 'anonymized';
            return (
              <article
                key={m.id}
                className="rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base font-bold text-[var(--kcn-text)] truncate">
                      {maskPii && !isAnon ? maskName(m.fullName) : m.fullName}
                    </div>
                    <div className="text-xs font-mono text-[var(--kcn-text-muted)] mt-0.5 tabular-nums">
                      {m.loginId} ·{' '}
                      {isAnon
                        ? t.common.anonymized
                        : m.hasAccount === false
                          ? t.members.accountNotIssued
                          : t.common.active}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--kcn-text)]">
                    {roleLabel(m.role, m.id)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-sm border-t border-[var(--kcn-border)] pt-3">
                  <div className="text-[var(--kcn-text)]">
                    <span className="font-mono text-xs text-[var(--kcn-text-muted)] mr-1.5">{m.branchCode}</span>
                    <span>{m.branchName}</span>
                    {m.title ? <span className="text-[var(--kcn-text-muted)]"> · {m.title}</span> : null}
                  </div>
                  <div className="text-xs text-[var(--kcn-text-muted)]">{m.organization}</div>
                  <div className="font-mono text-xs text-[var(--kcn-text)] break-all tabular-nums pt-0.5">
                    {maskPii && !isAnon ? maskEmail(m.email) : m.email}
                  </div>
                  <div className="font-mono text-xs text-[var(--kcn-text-muted)] tabular-nums">
                    {maskPii && !isAnon ? maskPhone(m.phone) : m.phone || '—'}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className={privacy.compliant ? 'text-[var(--kcn-ok)] font-medium' : 'text-[var(--kcn-warn)] font-medium'}>
                      {m.jurisdiction} · {privacy.compliant ? 'PIPA/PDP OK' : privacy.missingFlags.join(', ')}
                    </span>
                    <span className="font-mono text-[var(--kcn-text-subtle)] tabular-nums">
                      ~{m.retentionUntil}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--kcn-border)] pt-3">
                  {canEditMember(m) && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => setEditingMember(m)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      {t.members.editMember}
                    </Button>
                  )}
                  <button
                    type="button"
                    aria-label={`${t.members.exportData} ${m.loginId}`}
                    title={t.members.exportData}
                    onClick={() => onExportMemberJson(m)}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                  </button>

                  {canManageMembers && !isAnon && (isAdmin || m.role !== 'admin') && (
                    <>
                      {m.hasAccount === false ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label={`${t.members.issueAccount} ${m.loginId}`}
                          title={t.members.issueAccount}
                          onClick={async () => {
                            try {
                              const creds = await onIssueAccount(m.id);
                              if (creds) {
                                setIssuedCreds(creds);
                                setRegisteredOnlyName(null);
                              }
                            } catch (err) {
                              setFormError(err instanceof Error ? err.message : 'Failed to issue account');
                            }
                          }}
                        >
                          <UserPlus className="w-4 h-4" aria-hidden="true" />
                          {t.members.issueAccount}
                        </Button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`${t.members.resetPassword} ${m.loginId}`}
                          title={t.members.resetPassword}
                          onClick={async () => {
                            const creds = await onResetPassword(m.id);
                            if (creds) setIssuedCreds(creds);
                          }}
                          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}

                      {confirmEraseId === m.id ? (
                        <span className="inline-flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={async () => {
                              await onAnonymizeMember(m.id);
                              setConfirmEraseId(null);
                            }}
                            className="rounded-lg border border-[var(--kcn-danger)] px-3 py-2 text-xs font-bold text-[var(--kcn-danger)] cursor-pointer"
                          >
                            확인
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmEraseId(null)}
                            className="rounded-lg border border-[var(--kcn-border-strong)] px-3 py-2 text-xs text-[var(--kcn-text-muted)] cursor-pointer"
                          >
                            {t.common.cancel}
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`${t.members.anonymize} ${m.loginId}`}
                          title={t.members.anonymize}
                          onClick={() => setConfirmEraseId(m.id)}
                          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-danger)] hover:border-[var(--kcn-danger)] transition-colors cursor-pointer"
                        >
                          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* High-Density Member Roster Table (Desktop >= md) */}
      <div className="hidden md:block rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm sm:text-[15px]">
          <thead>
            <tr className="border-b border-[var(--kcn-border)] text-sm text-[var(--kcn-text-muted)]">
              <th className="py-3.5 px-5 font-semibold">{t.members.colLoginId}</th>
              <th className="py-3.5 px-5 font-semibold">{t.members.colName}</th>
              <th className="py-3.5 px-5 font-semibold">{t.members.colBranch}</th>
              <th className="py-3.5 px-5 font-semibold">{t.members.colContact}</th>
              <th className="py-3.5 px-5 font-semibold">{t.members.colRole}</th>
              <th className="py-3.5 px-5 font-semibold">{t.members.colCompliance}</th>
              <th className="py-3.5 px-5 font-semibold text-right">{t.members.colActions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--kcn-border)]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-base text-[var(--kcn-text-muted)]">
                  <div className="space-y-2.5">
                    <p>{isFiltering ? t.members.noSearchMatches : t.common.empty}</p>
                    {isFiltering && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setBranchFilter('all');
                        }}
                        className="text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                      >
                        {t.members.resetFilters}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filtered.map((m) => {
                const privacy = evaluateMemberPrivacyCompliance(m);
                const isAnon = m.status === 'anonymized';
                return (
                  <tr key={m.id} className="hover:bg-[var(--kcn-surface-alt)] transition-colors">
                    <td className="py-4 px-5 font-mono text-[13px] whitespace-nowrap tabular-nums">
                      <div className="font-semibold text-[var(--kcn-text)]">{m.loginId}</div>
                      <div className={`text-xs mt-0.5 ${!isAnon && m.hasAccount === false ? 'text-[var(--kcn-warn)] font-medium' : 'text-[var(--kcn-text-subtle)]'}`}>
                        {isAnon
                          ? t.common.anonymized
                          : m.hasAccount === false
                            ? t.members.accountNotIssued
                            : t.common.active}
                      </div>
                    </td>
                    <td className="py-4 px-5 whitespace-nowrap">
                      <div className="font-semibold text-[var(--kcn-text)]">
                        {maskPii && !isAnon ? maskName(m.fullName) : m.fullName}
                      </div>
                      <div className="text-[13px] text-[var(--kcn-text-muted)] mt-0.5">{m.title || '—'}</div>
                    </td>
                    <td className="py-4 px-5">
                      <div className="text-sm font-medium text-[var(--kcn-text)]">
                        <span className="font-mono text-[var(--kcn-text-muted)]">{m.branchCode}</span> · {m.branchName}
                      </div>
                      <div className="text-[13px] text-[var(--kcn-text-muted)] mt-0.5">{m.organization}</div>
                    </td>
                    <td className="py-4 px-5 font-mono text-[13px] whitespace-nowrap tabular-nums">
                      <div className="text-[var(--kcn-text)]">{maskPii && !isAnon ? maskEmail(m.email) : m.email}</div>
                      <div className="text-[var(--kcn-text-muted)] mt-0.5">
                        {maskPii && !isAnon ? maskPhone(m.phone) : m.phone || '—'}
                      </div>
                    </td>
                    <td className="py-4 px-5 text-sm font-medium whitespace-nowrap text-[var(--kcn-text)]">
                      {roleLabel(m.role, m.id)}
                    </td>
                    <td className="py-4 px-5 text-[13px] whitespace-nowrap">
                      <div className={privacy.compliant ? 'text-[var(--kcn-ok)] font-medium' : 'text-[var(--kcn-warn)] font-medium'}>
                        {m.jurisdiction} · {privacy.compliant ? 'PIPA/PDP OK' : privacy.missingFlags.join(', ')}
                      </div>
                      <div className="text-xs font-mono text-[var(--kcn-text-subtle)] tabular-nums mt-0.5">
                        ~{m.retentionUntil}
                      </div>
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canEditMember(m) && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            aria-label={`${t.members.editMember} ${m.loginId}`}
                            title={t.members.editMember}
                            onClick={() => setEditingMember(m)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        )}
                        <button
                          type="button"
                          aria-label={`${t.members.exportData} ${m.loginId}`}
                          title={t.members.exportData}
                          onClick={() => onExportMemberJson(m)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>

                        {canManageMembers && !isAnon && (isAdmin || m.role !== 'admin') && (
                          <>
                            {m.hasAccount === false ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                aria-label={`${t.members.issueAccount} ${m.loginId}`}
                                title={t.members.issueAccount}
                                onClick={async () => {
                                  try {
                                    const creds = await onIssueAccount(m.id);
                                    if (creds) {
                                      setIssuedCreds(creds);
                                      setRegisteredOnlyName(null);
                                    }
                                  } catch (err) {
                                    setFormError(err instanceof Error ? err.message : 'Failed to issue account');
                                  }
                                }}
                              >
                                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                {t.members.issueAccount}
                              </Button>
                            ) : (
                              <button
                                type="button"
                                aria-label={`${t.members.resetPassword} ${m.loginId}`}
                                title={t.members.resetPassword}
                                onClick={async () => {
                                  const creds = await onResetPassword(m.id);
                                  if (creds) setIssuedCreds(creds);
                                }}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {confirmEraseId === m.id ? (
                              <span className="inline-flex items-center gap-1.5 pl-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onAnonymizeMember(m.id);
                                    setConfirmEraseId(null);
                                  }}
                                  className="text-xs font-bold text-[var(--kcn-danger)] hover:underline cursor-pointer"
                                >
                                  확인
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmEraseId(null)}
                                  className="text-xs text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                                >
                                  {t.common.cancel}
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                aria-label={`${t.members.anonymize} ${m.loginId}`}
                                title={t.members.anonymize}
                                onClick={() => setConfirmEraseId(m.id)}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] text-[var(--kcn-danger)] hover:border-[var(--kcn-danger)] transition-colors cursor-pointer"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Member & Issue Credentials Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.members.modalTitle}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <div className="w-full max-w-xl h-[min(660px,88vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] shadow-2xl">
            <div className="shrink-0 flex items-center justify-between border-b border-[var(--kcn-border)] px-5 sm:px-7 py-4">
              <h2 className="text-xl font-bold tracking-tight">{t.members.modalTitle}</h2>
              <button
                type="button"
                aria-label={t.common.close}
                title={t.common.close}
                onClick={() => setShowCreateModal(false)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreate} className="flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="m-fullname" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.fullName} *
                    </label>
                    <input
                      id="m-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="홍길동 / Andi Wijaya"
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                    />
                  </div>
                  <div>
                    <label htmlFor="m-title" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.titleField}
                    </label>
                    <input
                      id="m-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="지부장 / Coordinator"
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="m-org" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.organization} *
                    </label>
                    <input
                      id="m-org"
                      type="text"
                      required
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="KCN Indonesia · Jakarta Center"
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <MemberGroupSelect
                      id="m-branch"
                      label={t.members.branchCode}
                      value={branchCode}
                      groups={groups}
                      searchPlaceholder={t.members.groupSearchPlaceholder}
                      noMatchesLabel={t.members.groupNoMatches}
                      onChange={handleGroupSelect}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="m-role" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.role}
                    </label>
                    <select
                      id="m-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as MemberRole)}
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                    >
                      <option value="member">{t.members.roleMember}</option>
                      {isAdmin && (
                        <>
                          <option value="author">{t.members.roleAuthor}</option>
                          <option value="approver">{t.members.roleApprover}</option>
                          <option value="admin">{t.members.roleAdmin}</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="m-email" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.email} *
                    </label>
                    <input
                      id="m-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="member@koreancenter.net"
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                    />
                  </div>
                  <div>
                    <label htmlFor="m-phone" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
                      {t.members.phone}
                    </label>
                    <input
                      id="m-phone"
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+62-812-0000-0000"
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                    />
                  </div>
                </div>

                {/* Privacy Consent Checkboxes (Korea PIPA & Indonesia UU PDP) */}
                <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-4 space-y-2.5 text-sm text-[var(--kcn-text-muted)]">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentPipa}
                      onChange={(e) => setConsentPipa(e.target.checked)}
                      className="mt-1 accent-[var(--kcn-accent)]"
                    />
                    <span>{t.members.consentPipa}</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentUuPdp}
                      onChange={(e) => setConsentUuPdp(e.target.checked)}
                      className="mt-1 accent-[var(--kcn-accent)]"
                    />
                    <span>{t.members.consentUuPdp}</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentCrossBorder}
                      onChange={(e) => setConsentCrossBorder(e.target.checked)}
                      className="mt-1 accent-[var(--kcn-accent)]"
                    />
                    <span>{t.members.consentCrossBorder}</span>
                  </label>
                </div>

                {/* Optional Account Issuance Toggle */}
                <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] p-4 space-y-1.5">
                  <label className="flex items-start gap-2.5 text-sm font-medium text-[var(--kcn-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={issueAccountOnCreate}
                      onChange={(e) => setIssueAccountOnCreate(e.target.checked)}
                      className="mt-1 accent-[var(--kcn-accent)]"
                    />
                    <span>{t.members.issueAccountOnCreate}</span>
                  </label>
                  <p className="text-xs text-[var(--kcn-text-muted)] pl-6">
                    {t.members.issueAccountOnCreateHint}
                  </p>
                </div>

                {formError && (
                  <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                    {formError}
                  </p>
                )}
              </div>

              <div className="shrink-0 border-t border-[var(--kcn-border)] px-5 sm:px-7 py-4 flex items-center justify-end gap-3 bg-[var(--kcn-surface)]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[var(--kcn-border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[var(--kcn-accent)] px-5 py-2.5 text-sm font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? t.common.loading
                    : issueAccountOnCreate
                      ? `${t.members.addMember} + ${t.members.issueAccount}`
                      : t.members.addMember}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Member Groups Management Modal */}
      {showGroupsModal && canManageGroups && (
        <MemberGroupsModal
          t={t}
          groups={managedGroups}
          members={members}
          isAdmin={isAdmin}
          maskPii={maskPii}
          onSaveGroup={onSaveGroup}
          onDeleteGroup={onDeleteGroup}
          onMembershipChange={onMembershipChange}
          onClose={() => setShowGroupsModal(false)}
        />
      )}
      {editingMember && (
        <MemberEditModal
          key={editingMember.id}
          t={t}
          member={editingMember}
          groups={groups}
          isAdmin={isAdmin}
          onClose={() => setEditingMember(null)}
          onSave={onUpdateMember}
        />
      )}
    </div>
  );
};
