import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2, UserPlus, Users } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  AuthUser,
  GroupMembership,
  GroupRole,
  GroupSettings,
  GroupVisibilityMode,
  Member,
  MemberGroup,
} from '../types';
import {
  GROUP_ROLES,
  MAX_BULK_GROUP_MEMBERS,
  canDeleteGroup,
  filterGroupsByQuery,
  matchesQuery,
  sortMembershipsByRole,
  summarizeMemberships,
  toggleIdSelection,
  toggleSelectAllIds,
  type GroupMemberEntry,
  type GroupSummary,
} from '../utils/groupSummary';
import { maskName } from '../utils/privacy';
import { AddGroupMembersModal } from './AddGroupMembersModal';
import { GroupVisibilityFields } from './GroupVisibilityFields';
import { Badge, Button, Input, PageHeader, Select } from './ui';

interface GroupsViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  maskPii: boolean;
  onSaveGroup: (payload: GroupSettings) => Promise<void>;
  onDeleteGroup: (code: string) => Promise<void>;
  onMembershipChange: () => Promise<void>;
}

type DetailTab = 'members' | 'settings';
type RoleFilter = 'all' | GroupRole;

export const GroupsView: React.FC<GroupsViewProps> = ({
  t,
  currentUser,
  members,
  groups,
  groupMemberships,
  maskPii,
  onSaveGroup,
  onDeleteGroup,
  onMembershipChange,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const managedGroups = useMemo(
    () =>
      isAdmin
        ? groups
        : groups.filter((group) =>
            groupMemberships.some(
              (m) => m.groupCode === group.code && m.groupRole === 'group_admin'
            )
          ),
    [groups, groupMemberships, isAdmin]
  );
  const managedKey = managedGroups.map((g) => g.code).join('|');

  const [query, setQuery] = useState('');
  const [selectedCode, setSelectedCode] = useState(managedGroups[0]?.code ?? '');
  const [tab, setTab] = useState<DetailTab>('members');
  const [entriesByGroup, setEntriesByGroup] = useState<Record<string, GroupMemberEntry[]>>({});
  const [settings, setSettings] = useState<GroupSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showAddMembersModal, setShowAddMembersModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [bulkRole, setBulkRole] = useState<GroupRole>('viewer');
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<GroupVisibilityMode>('own_group');
  const [newVisibleIds, setNewVisibleIds] = useState<string[]>([]);
  const [newVisibleGroupCodes, setNewVisibleGroupCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!selectedCode || !managedGroups.some((group) => group.code === selectedCode)) {
      setSelectedCode(managedGroups[0]?.code ?? '');
    }
  }, [managedGroups, selectedCode]);

  // Load membership rosters for every managed group (drives member counts and role summaries).
  useEffect(() => {
    if (managedGroups.length === 0) return;
    let active = true;
    setLoading(true);
    Promise.all(
      managedGroups.map((group) =>
        apiClient
          .listGroupMemberships(group.code)
          .then((result) => [group.code, result.members] as const)
      )
    )
      .then((pairs) => {
        if (active) setEntriesByGroup(Object.fromEntries(pairs));
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : t.members.groupLoadError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // managedKey captures the set of managed group codes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [managedKey, t.members.groupLoadError]);

  // Load editable settings (super administrators only) for the selected group.
  useEffect(() => {
    setConfirmDelete(false);
    setConfirmBulkRemove(false);
    setMemberQuery('');
    setRoleFilter('all');
    setSelectedMemberIds([]);
    if (!selectedCode || !isAdmin) {
      setSettings(null);
      return;
    }
    let active = true;
    setSettings(null);
    setSettingsLoading(true);
    apiClient
      .getGroupSettings(selectedCode)
      .then((result) => {
        if (active) setSettings(result.group);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : t.members.groupLoadError);
      })
      .finally(() => {
        if (active) setSettingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCode, isAdmin, t.members.groupLoadError]);

  const summaries = useMemo(() => {
    const result: Record<string, GroupSummary> = {};
    for (const group of managedGroups) {
      result[group.code] = summarizeMemberships(entriesByGroup[group.code] ?? []);
    }
    return result;
  }, [managedGroups, entriesByGroup]);

  const roleLabel = (role: GroupRole) =>
    ({
      group_admin: t.members.groupRoleAdmin,
      approver: t.members.groupRoleApprover,
      author: t.members.groupRoleAuthor,
      viewer: t.members.groupRoleViewer,
    })[role];
  const availableRoles: GroupRole[] = isAdmin
    ? [...GROUP_ROLES]
    : GROUP_ROLES.filter((role) => role !== 'group_admin');
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const memberName = (member: Member) => (maskPii ? maskName(member.fullName) : member.fullName);
  const nameOf = (id: string) => {
    const member = memberById.get(id);
    return member ? memberName(member) : id;
  };
  const isEntryLocked = (entry: GroupMemberEntry) => {
    const member = memberById.get(entry.memberId);
    return !isAdmin && (entry.groupRole === 'group_admin' || !member || member.role === 'admin');
  };

  const visibleGroups = filterGroupsByQuery(managedGroups, query);
  const selectedGroup = managedGroups.find((group) => group.code === selectedCode);
  const selectedEntries = entriesByGroup[selectedCode] ?? [];
  const selectedSummary = summaries[selectedCode];
  const rosterRows = sortMembershipsByRole(selectedEntries, nameOf).filter((entry) => {
    if (roleFilter !== 'all' && entry.groupRole !== roleFilter) return false;
    const member = memberById.get(entry.memberId);
    return matchesQuery(memberQuery, member?.fullName, member?.loginId, member?.organization);
  });
  const selectableVisibleIds = rosterRows
    .filter((entry) => !isEntryLocked(entry))
    .map((entry) => entry.memberId);
  const selectedIdSet = new Set(selectedMemberIds);
  const allVisibleSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedIdSet.has(id));

  const availableMembers = members.filter(
    (member) =>
      member.status === 'active' &&
      !selectedEntries.some((entry) => entry.memberId === member.id) &&
      (isAdmin || member.role !== 'admin')
  );

  const run = useCallback(
    async (action: () => Promise<void>, fallbackError: string) => {
      setBusy(true);
      setError('');
      setNotice('');
      try {
        await action();
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : fallbackError);
        return false;
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const validateGroup = (group: GroupSettings): boolean => {
    if (!/^[A-Z0-9_-]{2,10}$/.test(group.code)) {
      setError(t.members.groupCodeInvalid);
      return false;
    }
    if (!group.name.trim()) {
      setError(t.members.groupNameRequired);
      return false;
    }
    return true;
  };

  const saveGroup = async (group: GroupSettings) => {
    if (!validateGroup(group)) return false;
    return run(async () => {
      await onSaveGroup({ ...group, name: group.name.trim() });
      setNotice(t.members.groupSavedNotice);
    }, t.members.groupSaveError);
  };

  const refreshGroupEntries = async (code: string) => {
    const result = await apiClient.listGroupMemberships(code);
    setEntriesByGroup((prev) => ({ ...prev, [code]: result.members }));
  };

  const changeMembership = (id: string, role: GroupRole | null) =>
    run(async () => {
      if (role) await apiClient.setGroupMembership(selectedCode, id, role);
      else await apiClient.removeGroupMembership(selectedCode, id);
      await refreshGroupEntries(selectedCode);
      setSelectedMemberIds((prev) => prev.filter((item) => item !== id));
      await onMembershipChange();
    }, t.members.groupMembershipError);

  const handleBulkAddMembers = (memberIds: string[], role: GroupRole) =>
    run(async () => {
      const res = await apiClient.bulkUpdateGroupMemberships(selectedCode, {
        action: 'set_role',
        memberIds,
        groupRole: role,
      });
      setEntriesByGroup((prev) => ({ ...prev, [selectedCode]: res.members }));
      setNotice(
        t.members.groupBulkAddedNotice
          .replace('{count}', String(res.updatedCount))
          .replace('{role}', roleLabel(role))
      );
      await onMembershipChange();
    }, t.members.groupMembershipError);

  const handleBulkApplyRole = () => {
    if (selectedMemberIds.length === 0) return;
    void run(async () => {
      const res = await apiClient.bulkUpdateGroupMemberships(selectedCode, {
        action: 'set_role',
        memberIds: selectedMemberIds,
        groupRole: bulkRole,
      });
      setEntriesByGroup((prev) => ({ ...prev, [selectedCode]: res.members }));
      setSelectedMemberIds([]);
      setConfirmBulkRemove(false);
      setNotice(
        t.members.groupBulkRoleUpdatedNotice
          .replace('{count}', String(res.updatedCount))
          .replace('{role}', roleLabel(bulkRole))
      );
      await onMembershipChange();
    }, t.members.groupMembershipError);
  };

  const handleBulkRemove = () => {
    if (selectedMemberIds.length === 0) return;
    void run(async () => {
      const res = await apiClient.bulkUpdateGroupMemberships(selectedCode, {
        action: 'remove',
        memberIds: selectedMemberIds,
      });
      setEntriesByGroup((prev) => ({ ...prev, [selectedCode]: res.members }));
      setSelectedMemberIds([]);
      setConfirmBulkRemove(false);
      setNotice(
        t.members.groupBulkRemovedNotice.replace('{count}', String(res.updatedCount))
      );
      await onMembershipChange();
    }, t.members.groupMembershipError);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toUpperCase();
    if (groups.some((group) => group.code === code)) {
      setError(t.members.groupCodeExists);
      return;
    }
    const payload: GroupSettings = {
      code,
      name: newName,
      visibilityMode: newMode,
      visibleMemberIds: newVisibleIds,
      visibleGroupCodes: newVisibleGroupCodes,
    };
    if (await saveGroup(payload)) {
      setNewCode('');
      setNewName('');
      setNewMode('own_group');
      setNewVisibleIds([]);
      setNewVisibleGroupCodes([]);
      setShowCreate(false);
      setSelectedCode(code);
      setTab('members');
    }
  };

  const handleDelete = async () => {
    const code = selectedCode;
    const ok = await run(() => onDeleteGroup(code), t.members.groupDeleteError);
    if (ok) {
      setConfirmDelete(false);
      setEntriesByGroup((prev) => {
        const next = { ...prev };
        delete next[code];
        return next;
      });
    }
  };

  const deletable = canDeleteGroup(selectedSummary, groups.length);
  const modeLabel = (mode: GroupVisibilityMode) =>
    ({
      all: t.members.groupVisibilityAll,
      own_group: t.members.groupVisibilityOwn,
      custom: t.members.groupVisibilityCustom,
      selected_groups: t.members.groupVisibilitySelectedGroups,
    })[mode];

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title={t.members.groupsPageTitle}
        subtitle={t.members.groupsPageSubtitle}
        actions={
          isAdmin ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              aria-expanded={showCreate}
              onClick={() => {
                setShowCreate((open) => !open);
                setError('');
              }}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {t.members.addGroupBtn}
            </Button>
          ) : undefined
        }
      />

      {isAdmin && showCreate && (
        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4"
        >
          <h2 className="font-semibold">{t.members.addGroupBtn}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              id="new-group-code"
              label={t.members.groupCodeLabel}
              value={newCode}
              maxLength={10}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder={t.members.groupCodePlaceholder}
            />
            <Input
              id="new-group-name"
              label={t.members.groupNameLabel}
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t.members.groupNamePlaceholder}
            />
          </div>
          <GroupVisibilityFields
            t={t}
            members={members}
            groups={groups}
            maskPii={maskPii}
            mode={newMode}
            selected={newVisibleIds}
            selectedGroupCodes={newVisibleGroupCodes}
            onModeChange={setNewMode}
            onSelectedChange={setNewVisibleIds}
            onSelectedGroupCodesChange={setNewVisibleGroupCodes}
            prefix="new-group"
          />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t.members.addGroupBtn}
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setShowCreate(false)}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium text-[var(--kcn-ok)]">
          {notice}
        </p>
      )}

      {managedGroups.length === 0 ? (
        <p className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-6 text-center text-sm text-[var(--kcn-text-muted)]">
          {t.members.groupsEmpty}
        </p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Group list */}
          <section
            aria-label={t.members.groupsListHeading}
            className="space-y-3 rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-3 lg:self-start"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--kcn-text-subtle)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.members.groupSearchPlaceholder}
                aria-label={t.members.groupSearchPlaceholder}
                className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] py-2 pl-8 pr-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
              />
            </div>
            <ul className="max-h-[60vh] space-y-1.5 overflow-y-auto">
              {visibleGroups.length === 0 && (
                <li className="py-4 text-center text-sm text-[var(--kcn-text-muted)]">
                  {t.members.groupNoMatches}
                </li>
              )}
              {visibleGroups.map((group) => {
                const summary = summaries[group.code];
                const active = group.code === selectedCode;
                return (
                  <li key={group.code}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setSelectedCode(group.code)}
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)]'
                          : 'border-[var(--kcn-border)] hover:bg-[var(--kcn-surface-alt)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--kcn-accent)]">
                          {group.code}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--kcn-text-muted)]">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          {loading && !summary ? '…' : summary?.memberCount ?? 0}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-sm font-medium text-[var(--kcn-text)]">
                        {group.name}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Group detail */}
          {selectedGroup && (
            <section className="min-w-0 space-y-4 rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="text-xl font-bold">{selectedGroup.name}</h2>
                  <span className="font-mono text-sm text-[var(--kcn-text-muted)]">{selectedGroup.code}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5" aria-label={t.members.groupRoleSummary}>
                  <Badge variant="accent">
                    {t.members.groupTotalMembers}: {selectedSummary?.memberCount ?? 0}
                  </Badge>
                  {GROUP_ROLES.map((role) => (
                    <Badge
                      key={role}
                      variant="default"
                      className={selectedSummary?.roleCounts[role] ? '' : 'opacity-50'}
                    >
                      {roleLabel(role)} {selectedSummary?.roleCounts[role] ?? 0}
                    </Badge>
                  ))}
                  {settings && <Badge variant="default">{modeLabel(settings.visibilityMode)}</Badge>}
                </div>
              </div>

              <div role="tablist" aria-label={selectedGroup.name} className="flex gap-1 border-b border-[var(--kcn-border)]">
                {(['members', ...(isAdmin ? ['settings'] : [])] as DetailTab[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium cursor-pointer ${
                      tab === id
                        ? 'border-[var(--kcn-accent)] text-[var(--kcn-accent)]'
                        : 'border-transparent text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {id === 'members' ? t.members.groupMemberships : t.members.groupSettingsHeading}
                  </button>
                ))}
              </div>

              {tab === 'members' && (
                <div className="space-y-3">
                  {/* Always-visible roster search, role filter, and Add Members modal trigger */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[180px] flex-1">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--kcn-text-subtle)]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={memberQuery}
                        onChange={(e) => setMemberQuery(e.target.value)}
                        placeholder={t.members.groupMemberSearchPlaceholder}
                        aria-label={t.members.groupMemberSearchPlaceholder}
                        className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] py-2 pl-8 pr-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
                      />
                    </div>
                    <Select
                      aria-label={t.members.groupRoleFilterLabel}
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
                      className="!w-auto"
                      options={[
                        { value: 'all', label: t.members.groupRoleFilterAll },
                        ...GROUP_ROLES.map((role) => ({ value: role, label: roleLabel(role) })),
                      ]}
                    />
                    <Button
                      type="button"
                      variant="primary"
                      size="md"
                      disabled={busy}
                      onClick={() => setShowAddMembersModal(true)}
                    >
                      <UserPlus className="h-4 w-4" aria-hidden="true" />
                      {t.members.groupAddMembersBtn}
                    </Button>
                  </div>

                  {/* Contextual Bulk Action Bar */}
                  {selectedMemberIds.length > 0 && (
                    <div
                      role="region"
                      aria-label={t.members.groupBulkActionsLabel}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="accent">
                          {t.members.groupSelectedCount.replace('{count}', String(selectedMemberIds.length))}
                        </Badge>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setSelectedMemberIds([]);
                            setConfirmBulkRemove(false);
                          }}
                          className="text-xs font-medium text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] underline cursor-pointer"
                        >
                          {t.members.groupClearSelection}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          aria-label={t.members.groupBulkRoleSelectLabel}
                          value={bulkRole}
                          disabled={busy}
                          onChange={(e) => setBulkRole(e.target.value as GroupRole)}
                          className="!w-auto"
                          options={availableRoles.map((role) => ({ value: role, label: roleLabel(role) }))}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={handleBulkApplyRole}
                        >
                          {t.members.groupBulkApplyRoleBtn}
                        </Button>

                        {!confirmBulkRemove ? (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={busy}
                            onClick={() => setConfirmBulkRemove(true)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {t.members.groupBulkRemoveBtn}
                          </Button>
                        ) : (
                          <span className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--kcn-danger)] bg-[var(--kcn-surface)] px-2 py-1 text-xs">
                            <span>
                              {t.members.groupBulkRemoveConfirm.replace(
                                '{count}',
                                String(selectedMemberIds.length)
                              )}
                            </span>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={busy}
                              onClick={handleBulkRemove}
                            >
                              {t.members.groupBulkRemoveConfirmBtn}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => setConfirmBulkRemove(false)}
                            >
                              {t.common.cancel}
                            </Button>
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedEntries.length === 0 ? (
                    <p className="py-3 text-sm text-[var(--kcn-text-muted)]">{t.members.groupNoMembers}</p>
                  ) : (
                    <div className="rounded-lg border border-[var(--kcn-border)]">
                      <div className="flex items-center justify-between border-b border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-3 py-2 text-xs text-[var(--kcn-text-muted)]">
                        <label className="inline-flex items-center gap-2 font-medium text-[var(--kcn-text)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            disabled={busy || selectableVisibleIds.length === 0}
                            onChange={() => {
                              setConfirmBulkRemove(false);
                              setSelectedMemberIds((prev) =>
                                toggleSelectAllIds(prev, selectableVisibleIds, MAX_BULK_GROUP_MEMBERS)
                              );
                            }}
                            className="accent-[var(--kcn-accent)]"
                          />
                          <span>{t.members.groupSelectAllVisible}</span>
                        </label>
                        <span className="font-mono tabular-nums">
                          {rosterRows.length} / {selectedEntries.length}
                        </span>
                      </div>

                      <ul className="divide-y divide-[var(--kcn-border)]">
                        {rosterRows.map((entry) => {
                          const member = memberById.get(entry.memberId);
                          const locked = isEntryLocked(entry);
                          const checked = selectedIdSet.has(entry.memberId);
                          return (
                            <li
                              key={entry.memberId}
                              className={`flex flex-wrap items-center gap-2 px-3 py-2 ${
                                checked ? 'bg-[var(--kcn-accent-soft)]/50' : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                aria-label={`${t.members.groupSelectMember} ${nameOf(entry.memberId)}`}
                                checked={checked}
                                disabled={
                                  busy ||
                                  locked ||
                                  (!checked && selectedMemberIds.length >= MAX_BULK_GROUP_MEMBERS)
                                }
                                onChange={() => {
                                  setConfirmBulkRemove(false);
                                  setSelectedMemberIds((prev) =>
                                    toggleIdSelection(prev, entry.memberId, MAX_BULK_GROUP_MEMBERS)
                                  );
                                }}
                                className="accent-[var(--kcn-accent)] shrink-0"
                              />
                              <span className="min-w-0 flex-1 text-sm">
                                <span className="font-medium">{nameOf(entry.memberId)}</span>
                                {member && (
                                  <span className="text-[var(--kcn-text-muted)]">
                                    {' '}({member.loginId})
                                    {member.organization ? ` · ${member.organization}` : ''}
                                  </span>
                                )}
                              </span>
                              <Select
                                aria-label={`${t.members.role} ${nameOf(entry.memberId)}`}
                                value={entry.groupRole}
                                disabled={busy || locked}
                                onChange={(e) =>
                                  void changeMembership(entry.memberId, e.target.value as GroupRole)
                                }
                                className="!w-auto"
                                options={[
                                  ...(entry.groupRole === 'group_admin' && !isAdmin
                                    ? [{ value: 'group_admin', label: roleLabel('group_admin') }]
                                    : []),
                                  ...availableRoles.map((role) => ({ value: role, label: roleLabel(role) })),
                                ]}
                              />
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={busy || locked}
                                aria-label={`${t.members.groupRemoveMember} ${nameOf(entry.memberId)}`}
                                onClick={() => void changeMembership(entry.memberId, null)}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </li>
                          );
                        })}
                        {rosterRows.length === 0 && (
                          <li className="py-4 text-center text-sm text-[var(--kcn-text-muted)]">
                            {t.members.groupNoMatches}
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {tab === 'settings' && isAdmin && (
                <div className="space-y-3">
                  {settingsLoading && <p role="status">{t.common.loading}</p>}
                  {settings && !settingsLoading && (
                    <>
                      <Input
                        id="edit-group-name"
                        label={t.members.groupNameLabel}
                        value={settings.name}
                        maxLength={40}
                        onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                      />
                      <GroupVisibilityFields
                        t={t}
                        members={members}
                        groups={groups}
                        maskPii={maskPii}
                        mode={settings.visibilityMode}
                        selected={settings.visibleMemberIds}
                        selectedGroupCodes={settings.visibleGroupCodes ?? []}
                        excludeGroupCode={settings.code}
                        onModeChange={(visibilityMode) => setSettings({ ...settings, visibilityMode })}
                        onSelectedChange={(visibleMemberIds) => setSettings({ ...settings, visibleMemberIds })}
                        onSelectedGroupCodesChange={(visibleGroupCodes) =>
                          setSettings({ ...settings, visibleGroupCodes })
                        }
                        prefix="edit-group"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="primary" disabled={busy} onClick={() => void saveGroup(settings)}>
                          {t.members.saveGroupBtn}
                        </Button>
                        {!confirmDelete ? (
                          <Button
                            type="button"
                            variant="danger"
                            disabled={busy || !deletable}
                            onClick={() => setConfirmDelete(true)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            {t.members.deleteGroupBtn}
                          </Button>
                        ) : (
                          <span className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[var(--kcn-danger)] px-2.5 py-1.5 text-sm">
                            <span>{t.members.groupDeleteConfirm.replace('{name}', selectedGroup.name)}</span>
                            <Button type="button" variant="danger" size="sm" disabled={busy} onClick={() => void handleDelete()}>
                              {t.members.deleteGroupBtn}
                            </Button>
                            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>
                              {t.common.cancel}
                            </Button>
                          </span>
                        )}
                        {!deletable && (
                          <span className="text-xs text-[var(--kcn-text-muted)]">
                            {t.members.groupDeleteBlocked}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {showAddMembersModal && selectedGroup && (
        <AddGroupMembersModal
          t={t}
          group={selectedGroup}
          availableMembers={availableMembers}
          groups={groups}
          availableRoles={availableRoles}
          roleLabel={roleLabel}
          maskPii={maskPii}
          busy={busy}
          onSubmit={handleBulkAddMembers}
          onClose={() => setShowAddMembersModal(false)}
        />
      )}
    </div>
  );
};
