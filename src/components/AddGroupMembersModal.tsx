import React, { useMemo, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { GroupRole, Member, MemberGroup } from '../types';
import {
  MAX_BULK_GROUP_MEMBERS,
  matchesQuery,
  toggleIdSelection,
  toggleSelectAllIds,
} from '../utils/groupSummary';
import { maskName } from '../utils/privacy';
import { Badge, Button, Modal, Select } from './ui';

interface AddGroupMembersModalProps {
  t: TranslationDict;
  group: MemberGroup;
  availableMembers: Member[];
  groups: MemberGroup[];
  availableRoles: GroupRole[];
  roleLabel: (role: GroupRole) => string;
  maskPii: boolean;
  busy: boolean;
  onSubmit: (memberIds: string[], role: GroupRole) => Promise<boolean>;
  onClose: () => void;
}

export const AddGroupMembersModal: React.FC<AddGroupMembersModalProps> = ({
  t,
  group,
  availableMembers,
  groups,
  availableRoles,
  roleLabel,
  maskPii,
  busy,
  onSubmit,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [role, setRole] = useState<GroupRole>('viewer');

  const filteredMembers = useMemo(
    () =>
      availableMembers.filter((member) => {
        if (branchFilter !== 'all' && member.branchCode !== branchFilter) return false;
        return matchesQuery(query, member.fullName, member.loginId, member.organization);
      }),
    [availableMembers, branchFilter, query]
  );

  const visibleIds = useMemo(() => filteredMembers.map((m) => m.id), [filteredMembers]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  const atLimit = selectedIds.length >= MAX_BULK_GROUP_MEMBERS;

  const displayName = (member: Member) => (maskPii ? maskName(member.fullName) : member.fullName);

  const handleConfirm = async () => {
    if (selectedIds.length === 0 || busy) return;
    const ok = await onSubmit(selectedIds, role);
    if (ok) onClose();
  };

  return (
    <Modal
      isOpen
      size="lg"
      title={t.members.groupAddMembersModalTitle.replace('{name}', group.name)}
      titleId="add-group-members-modal-title"
      closeLabel={t.common.close}
      closeDisabled={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="bulk-add-role" className="text-xs font-semibold text-[var(--kcn-text-muted)]">
              {t.members.role}
            </label>
            <Select
              id="bulk-add-role"
              aria-label={t.members.role}
              value={role}
              disabled={busy}
              onChange={(e) => setRole(e.target.value as GroupRole)}
              className="!w-auto"
              options={availableRoles.map((item) => ({ value: item, label: roleLabel(item) }))}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || selectedIds.length === 0}
              onClick={() => void handleConfirm()}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {t.members.groupAddSelectedBtn.replace('{count}', String(selectedIds.length))}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px]">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--kcn-text-subtle)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.members.groupMemberSearchPlaceholder}
              aria-label={t.members.groupMemberSearchPlaceholder}
              className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] py-2 pl-8 pr-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
            />
          </div>
          <Select
            aria-label={t.members.branchCode}
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            options={[
              { value: 'all', label: t.members.groupAllBranchesOption },
              ...groups.map((item) => ({ value: item.code, label: `${item.code} — ${item.name}` })),
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-3 py-2 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-[var(--kcn-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              disabled={visibleIds.length === 0 || busy}
              onChange={() =>
                setSelectedIds((prev) => toggleSelectAllIds(prev, visibleIds, MAX_BULK_GROUP_MEMBERS))
              }
              className="accent-[var(--kcn-accent)]"
            />
            <span>{t.members.groupSelectAllVisible}</span>
          </label>
          <div className="flex items-center gap-2">
            <Badge variant={selectedIds.length > 0 ? 'accent' : 'default'}>
              {t.members.groupSelectedCount.replace('{count}', String(selectedIds.length))}
            </Badge>
            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelectedIds([])}
                className="text-xs font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] underline cursor-pointer"
              >
                {t.members.groupClearSelection}
              </button>
            )}
          </div>
        </div>

        {availableMembers.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--kcn-text-muted)]">
            {t.members.groupNoAvailableMembers}
          </p>
        ) : filteredMembers.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--kcn-text-muted)]">
            {t.members.groupNoMatches}
          </p>
        ) : (
          <ul className="max-h-72 divide-y divide-[var(--kcn-border)] overflow-y-auto rounded-lg border border-[var(--kcn-border)]">
            {filteredMembers.map((member) => {
              const checked = selectedSet.has(member.id);
              const disabled = busy || (!checked && atLimit);
              return (
                <li key={member.id}>
                  <label
                    className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors ${
                      disabled
                        ? 'opacity-50 cursor-not-allowed'
                        : 'hover:bg-[var(--kcn-surface-alt)] cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() =>
                        setSelectedIds((prev) => toggleIdSelection(prev, member.id, MAX_BULK_GROUP_MEMBERS))
                      }
                      className="accent-[var(--kcn-accent)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-[var(--kcn-text)]">{displayName(member)}</span>
                      <span className="text-[var(--kcn-text-muted)]">
                        {' '}({member.loginId})
                        {member.organization ? ` · ${member.organization}` : ''}
                      </span>
                    </span>
                    <span className="font-mono text-xs text-[var(--kcn-text-subtle)] shrink-0">
                      {member.branchCode}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-xs text-[var(--kcn-text-muted)]">{t.members.groupBulkLimitHint}</p>
      </div>
    </Modal>
  );
};
