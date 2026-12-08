import React, { useMemo, useState } from 'react';
import { Building2, Check, Search, UserCheck, Users, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { Member, MemberGroup } from '../types';

export interface RecipientSelection {
  recipientOrg: string;
  recipientName: string;
  recipientEmail: string;
  recipientMemberIds: string[];
}

interface RecipientDirectoryModalProps {
  t: TranslationDict;
  target: 'recipient' | 'cc';
  members: Member[];
  groups: MemberGroup[];
  currentCcLine: string;
  onSelectRecipient: (selection: RecipientSelection) => void;
  onChangeCcLine: (nextCcLine: string) => void;
  onClose: () => void;
}

function isUsableEmail(email: string | undefined): boolean {
  if (!email) return false;
  const trimmed = email.trim();
  return trimmed.includes('@') && !trimmed.includes('*');
}

function parseCcItems(ccLine: string): string[] {
  return ccLine
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatGroupCcLabel(group: MemberGroup): string {
  return `${group.name} (${group.code})`;
}

function formatMemberCcLabel(member: Member): string {
  const roleSuffix = member.title ? ` ${member.title}` : '';
  return `${member.fullName}${roleSuffix} (${member.branchName || member.branchCode})`;
}

export const RecipientDirectoryModal: React.FC<RecipientDirectoryModalProps> = ({
  t,
  target,
  members,
  groups,
  currentCcLine,
  onSelectRecipient,
  onChangeCcLine,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'groups' | 'members'>('groups');
  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const memberCountByGroup = useMemo(() => {
    const counts = new Map<string, Member[]>();
    for (const m of activeMembers) {
      const list = counts.get(m.branchCode) || [];
      list.push(m);
      counts.set(m.branchCode, list);
    }
    return counts;
  }, [activeMembers]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.code.toLowerCase().includes(q) ||
        g.name.toLowerCase().includes(q)
    );
  }, [groups, query]);

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeMembers.filter((m) => {
      if (branchFilter !== 'all' && m.branchCode !== branchFilter) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.organization.toLowerCase().includes(q) ||
        m.branchCode.toLowerCase().includes(q) ||
        m.branchName.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q) ||
        (isUsableEmail(m.email) && m.email.toLowerCase().includes(q))
      );
    });
  }, [activeMembers, branchFilter, query]);

  const ccItems = useMemo(() => parseCcItems(currentCcLine), [currentCcLine]);

  const isCcSelected = (label: string) =>
    ccItems.some((item) => item.toLowerCase() === label.toLowerCase());

  const toggleCcItem = (label: string) => {
    if (isCcSelected(label)) {
      const next = ccItems.filter((item) => item.toLowerCase() !== label.toLowerCase());
      onChangeCcLine(next.join(', '));
    } else {
      onChangeCcLine([...ccItems, label].join(', '));
    }
  };

  const handlePickAllChapters = () => {
    const allLabel = t.composer.allChaptersGroupLabel;
    if (target === 'cc') {
      toggleCcItem(allLabel);
      return;
    }
    const firstEmail = activeMembers.find((m) => isUsableEmail(m.email))?.email || '';
    onSelectRecipient({
      recipientOrg: allLabel,
      recipientName: t.composer.allMembersTitle,
      recipientEmail: firstEmail,
      recipientMemberIds: activeMembers.map((member) => member.id),
    });
    onClose();
  };

  const handlePickGroup = (group: MemberGroup) => {
    const groupMembers = memberCountByGroup.get(group.code) || [];
    if (target === 'cc') {
      toggleCcItem(formatGroupCcLabel(group));
      return;
    }
    const representative = groupMembers[0];
    const groupEmail =
      groupMembers.find((m) => isUsableEmail(m.email))?.email || '';
    const recipientName =
      groupMembers.length === 1 && representative
        ? representative.title
          ? `${representative.fullName} ${representative.title}`
          : representative.fullName
        : `${group.name} ${t.composer.groupMembersSuffix}`;

    onSelectRecipient({
      recipientOrg: `${group.name} (${group.code})`,
      recipientName,
      recipientEmail: groupEmail,
      recipientMemberIds: groupMembers.map((member) => member.id),
    });
    onClose();
  };

  const handlePickMember = (member: Member) => {
    if (target === 'cc') {
      toggleCcItem(formatMemberCcLabel(member));
      return;
    }
    onSelectRecipient({
      recipientOrg: member.organization || member.branchName || member.branchCode,
      recipientName: member.title ? `${member.fullName} ${member.title}` : member.fullName,
      recipientEmail: isUsableEmail(member.email) ? member.email : '',
      recipientMemberIds: [member.id],
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={target === 'recipient' ? t.composer.directoryRecipientTitle : t.composer.directoryCcTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg h-[min(560px,84vh)] rounded-2xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--kcn-border)]">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[var(--kcn-accent)] shrink-0" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--kcn-text)] truncate">
              {target === 'recipient'
                ? t.composer.directoryRecipientTitle
                : t.composer.directoryCcTitle}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t.common.close}
            title={t.common.close}
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs + Search */}
        <div className="shrink-0 px-5 py-3.5 space-y-3 border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)]/50">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] p-1">
            <button
              type="button"
              aria-label={`${t.composer.directoryGroupsTab} (${groups.length})`}
              title={`${t.composer.directoryGroupsTab} (${groups.length})`}
              onClick={() => setActiveTab('groups')}
              className={`inline-flex items-center justify-center h-8 rounded-md transition-colors cursor-pointer ${
                activeTab === 'groups'
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`${t.composer.directoryMembersTab} (${activeMembers.length})`}
              title={`${t.composer.directoryMembersTab} (${activeMembers.length})`}
              onClick={() => setActiveTab('members')}
              className={`inline-flex items-center justify-center h-8 rounded-md transition-colors cursor-pointer ${
                activeTab === 'members'
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-[var(--kcn-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.composer.directorySearchPlaceholder}
                className="w-full h-9 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] pl-8 pr-3 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
              />
            </div>

            {activeTab === 'members' && (
              <select
                aria-label={t.composer.directoryGroupsTab}
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="w-28 sm:w-36 h-9 shrink-0 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2.5 text-xs text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
              >
                <option value="all">{t.common.all}</option>
                {groups.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.code} · {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* List Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
          {activeTab === 'groups' ? (
            <>
              {!query.trim() && (
                <button
                  type="button"
                  onClick={handlePickAllChapters}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    target === 'cc' && isCcSelected(t.composer.allChaptersGroupLabel)
                      ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                      : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] hover:border-[var(--kcn-accent)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--kcn-text)]">
                      {t.composer.allChaptersGroupLabel}
                    </div>
                    <div className="text-xs font-mono text-[var(--kcn-text-muted)] tabular-nums mt-0.5">
                      ALL · {activeMembers.length}
                    </div>
                  </div>
                  {target === 'cc' && isCcSelected(t.composer.allChaptersGroupLabel) && (
                    <Check className="w-4 h-4 text-[var(--kcn-accent)] shrink-0" />
                  )}
                </button>
              )}

              {filteredGroups.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--kcn-text-muted)]">
                  {t.common.empty}
                </p>
              ) : (
                filteredGroups.map((g) => {
                  const count = memberCountByGroup.get(g.code)?.length ?? 0;
                  const ccLabel = formatGroupCcLabel(g);
                  const selected = target === 'cc' && isCcSelected(ccLabel);
                  return (
                    <button
                      key={g.code}
                      type="button"
                      onClick={() => handlePickGroup(g)}
                      className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                          : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] hover:border-[var(--kcn-accent)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--kcn-text)] truncate">
                          {g.name}
                        </div>
                        <div className="text-xs font-mono text-[var(--kcn-text-muted)] tabular-nums mt-0.5">
                          {g.code} · {count}
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-[var(--kcn-accent)] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </>
          ) : filteredMembers.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--kcn-text-muted)]">
              {t.common.empty}
            </p>
          ) : (
            filteredMembers.map((m) => {
              const ccLabel = formatMemberCcLabel(m);
              const selected = target === 'cc' && isCcSelected(ccLabel);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handlePickMember(m)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                      : 'border-[var(--kcn-border)] bg-[var(--kcn-bg)] hover:border-[var(--kcn-accent)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[var(--kcn-text)] truncate">
                        {m.fullName}
                      </span>
                      {m.title && (
                        <span className="text-xs text-[var(--kcn-text-muted)] truncate">
                          {m.title}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--kcn-text-muted)] truncate mt-0.5">
                      {m.organization} · {m.branchCode}
                      {isUsableEmail(m.email) ? ` · ${m.email}` : ''}
                    </div>
                  </div>
                  {selected && (
                    <Check className="w-4 h-4 text-[var(--kcn-accent)] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Footer (shown in CC multi-select mode) */}
        {target === 'cc' && (
          <div className="shrink-0 px-5 py-3 border-t border-[var(--kcn-border)] bg-[var(--kcn-bg)]/60 flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--kcn-text-muted)] font-mono tabular-nums truncate">
              {ccItems.length > 0 ? `${ccItems.length} · ${ccItems.join(', ')}` : '0'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[var(--kcn-accent)] px-4 py-1.5 text-xs font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.common.close}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
