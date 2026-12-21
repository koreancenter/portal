import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type { GroupMembership, GroupRole, GroupSettings, GroupVisibilityMode, Member, MemberGroup } from '../types';
import { maskName } from '../utils/privacy';
import { Button, Input, Modal, Select } from './ui';
import { MemberGroupSelect } from './MemberGroupSelect';

interface MemberGroupsModalProps {
  t: TranslationDict;
  groups: MemberGroup[];
  members: Member[];
  isAdmin: boolean;
  maskPii: boolean;
  onSaveGroup: (payload: GroupSettings) => Promise<void>;
  onDeleteGroup: (code: string) => Promise<void>;
  onMembershipChange: () => Promise<void>;
  onClose: () => void;
}

function VisibilityFields({
  t,
  members,
  groups,
  maskPii,
  mode,
  selected,
  selectedGroupCodes,
  excludeGroupCode,
  onModeChange,
  onSelectedChange,
  onSelectedGroupCodesChange,
  prefix,
}: {
  t: TranslationDict;
  members: Member[];
  groups: MemberGroup[];
  maskPii: boolean;
  mode: GroupVisibilityMode;
  selected: string[];
  selectedGroupCodes: string[];
  excludeGroupCode?: string;
  onModeChange: (mode: GroupVisibilityMode) => void;
  onSelectedChange: (ids: string[]) => void;
  onSelectedGroupCodesChange: (codes: string[]) => void;
  prefix: string;
}) {
  const [groupQuery, setGroupQuery] = useState('');
  const filteredGroups = groups.filter((group) => {
    if (excludeGroupCode && group.code === excludeGroupCode) return false;
    const q = groupQuery.trim().toLowerCase();
    if (!q) return true;
    return group.code.toLowerCase().includes(q) || group.name.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-2">
      <Select
        id={`${prefix}-visibility`}
        label={t.members.groupVisibility}
        value={mode}
        onChange={(e) => onModeChange(e.target.value as GroupVisibilityMode)}
        options={[
          { value: 'own_group', label: t.members.groupVisibilityOwn },
          { value: 'all', label: t.members.groupVisibilityAll },
          { value: 'custom', label: t.members.groupVisibilityCustom },
          { value: 'selected_groups', label: t.members.groupVisibilitySelectedGroups },
        ]}
      />
      {mode === 'custom' && (
        <fieldset className="max-h-36 overflow-y-auto rounded-lg border border-[var(--kcn-border)] p-2">
          <legend className="text-xs font-semibold">{t.members.groupVisibleMembers}</legend>
          {members.map((member) => (
            <label key={member.id} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" checked={selected.includes(member.id)}
                disabled={!selected.includes(member.id) && selected.length >= 200}
                onChange={(e) => onSelectedChange(e.target.checked
                  ? [...selected, member.id] : selected.filter((id) => id !== member.id))} />
              <span>{maskPii ? maskName(member.fullName) : member.fullName} ({member.loginId})</span>
            </label>
          ))}
          <p className="text-xs text-[var(--kcn-text-muted)]">{t.members.groupVisibleLimit}</p>
        </fieldset>
      )}
      {mode === 'selected_groups' && (
        <fieldset className="rounded-lg border border-[var(--kcn-border)] p-2 space-y-2">
          <legend className="text-xs font-semibold">{t.members.groupVisibleGroups}</legend>
          <input
            type="text"
            value={groupQuery}
            onChange={(e) => setGroupQuery(e.target.value)}
            placeholder={t.members.groupSearchPlaceholder}
            aria-label={t.members.groupSearchPlaceholder}
            className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]"
          />
          <div className="max-h-40 overflow-y-auto space-y-0.5">
            {filteredGroups.length === 0 ? (
              <p className="py-2 text-center text-xs text-[var(--kcn-text-muted)]">{t.members.groupNoMatches}</p>
            ) : (
              filteredGroups.map((group) => (
                <label key={group.code} className="flex items-start gap-2 py-1 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[var(--kcn-accent)]"
                    checked={selectedGroupCodes.includes(group.code)}
                    disabled={!selectedGroupCodes.includes(group.code) && selectedGroupCodes.length >= 100}
                    onChange={(e) =>
                      onSelectedGroupCodesChange(
                        e.target.checked
                          ? [...selectedGroupCodes, group.code]
                          : selectedGroupCodes.filter((code) => code !== group.code)
                      )
                    }
                  />
                  <span className="min-w-0 break-words">
                    <span className="font-mono font-semibold">{group.code}</span>
                    <span className="text-[var(--kcn-text-muted)]"> — </span>
                    <span>{group.name}</span>
                  </span>
                </label>
              ))
            )}
          </div>
          <p className="text-xs text-[var(--kcn-text-muted)]">{t.members.groupVisibleGroupsLimit}</p>
        </fieldset>
      )}
    </div>
  );
}

export const MemberGroupsModal: React.FC<MemberGroupsModalProps> = ({
  t, groups, members, isAdmin, maskPii, onSaveGroup, onDeleteGroup, onMembershipChange, onClose,
}) => {
  const [selectedCode, setSelectedCode] = useState(groups[0]?.code ?? '');
  const [settings, setSettings] = useState<GroupSettings | null>(null);
  const [memberships, setMemberships] = useState<Omit<GroupMembership, 'groupCode'>[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<GroupVisibilityMode>('own_group');
  const [newVisibleIds, setNewVisibleIds] = useState<string[]>([]);
  const [newVisibleGroupCodes, setNewVisibleGroupCodes] = useState<string[]>([]);
  const [memberId, setMemberId] = useState('');
  const [newRole, setNewRole] = useState<GroupRole>('viewer');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedCode || !groups.some((group) => group.code === selectedCode)) {
      setSelectedCode(groups[0]?.code ?? '');
    }
  }, [groups, selectedCode]);

  useEffect(() => {
    if (!selectedCode) return;
    let active = true;
    setSettings(null);
    setMemberships([]);
    setLoaded(false);
    setError('');
    setLoading(true);
    Promise.all([
      apiClient.listGroupMemberships(selectedCode),
      isAdmin ? apiClient.getGroupSettings(selectedCode) : Promise.resolve(null),
    ]).then(([membershipResult, settingsResult]) => {
      if (!active) return;
      setMemberships(membershipResult.members);
      setSettings(settingsResult?.group ?? null);
      setLoaded(true);
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : t.members.groupLoadError);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [selectedCode, isAdmin, t.members.groupLoadError]);

  const roleLabel = (role: GroupRole) => ({
    group_admin: t.members.groupRoleAdmin,
    approver: t.members.groupRoleApprover,
    author: t.members.groupRoleAuthor,
    viewer: t.members.groupRoleViewer,
  })[role];
  const availableRoles: GroupRole[] = isAdmin
    ? ['group_admin', 'approver', 'author', 'viewer'] : ['approver', 'author', 'viewer'];

  const saveGroup = async (group: GroupSettings) => {
    if (!/^[A-Z0-9_-]{2,10}$/.test(group.code)) {
      setError(t.members.groupCodeInvalid);
      return false;
    }
    if (!group.name.trim()) {
      setError(t.members.groupNameRequired);
      return false;
    }
    setBusy(true);
    setError('');
    try {
      await onSaveGroup({ ...group, name: group.name.trim() });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t.members.groupSaveError);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const changeMembership = async (id: string, role: GroupRole | null) => {
    setBusy(true);
    setError('');
    try {
      if (role) await apiClient.setGroupMembership(selectedCode, id, role);
      else await apiClient.removeGroupMembership(selectedCode, id);
      const result = await apiClient.listGroupMemberships(selectedCode);
      setMemberships(result.members);
      setMemberId('');
      await onMembershipChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.members.groupMembershipError);
    } finally {
      setBusy(false);
    }
  };

  const availableMembers = members.filter((member) =>
    member.status === 'active' && !memberships.some((membership) => membership.memberId === member.id) &&
    (isAdmin || member.role !== 'admin'));
  const memberName = (member: Member) => maskPii ? maskName(member.fullName) : member.fullName;
  const closeModal = () => {
    if (!busy) onClose();
  };

  return (
    <Modal
      isOpen
      size="xl"
      title={t.members.groupModalTitle}
      titleId="member-groups-modal-title"
      closeLabel={t.common.close}
      closeDisabled={busy}
      onClose={closeModal}
      onBackdropClick={false}
      overlayClassName="!z-[60]"
      backdropClassName="!bg-black/70"
      className="!max-w-2xl !max-h-[86vh] text-[var(--kcn-text)]"
      footer={
        <div className="text-right">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            {t.common.close}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
          {isAdmin && (
            <form className="space-y-3 rounded-lg border border-[var(--kcn-border)] p-3" onSubmit={async (e) => {
              e.preventDefault();
              const code = newCode.trim().toUpperCase();
              if (groups.some((group) => group.code === code)) {
                setError(t.members.groupCodeExists);
                return;
              }
              if (await saveGroup({
                code,
                name: newName,
                visibilityMode: newMode,
                visibleMemberIds: newVisibleIds,
                visibleGroupCodes: newVisibleGroupCodes,
              })) {
                setNewCode('');
                setNewName('');
                setNewMode('own_group');
                setNewVisibleIds([]);
                setNewVisibleGroupCodes([]);
                setSelectedCode(code);
              }
            }}>
              <h3 className="font-semibold">{t.members.addGroupBtn}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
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
              <VisibilityFields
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
              <Button type="submit" disabled={busy} variant="primary">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t.members.addGroupBtn}
              </Button>
            </form>
          )}
          {groups.length > 0 && (
            <div className="space-y-3">
              <MemberGroupSelect
                id="managed-group"
                label={t.members.branchCode}
                value={selectedCode}
                groups={groups}
                disabled={busy}
                searchPlaceholder={t.members.groupSearchPlaceholder}
                noMatchesLabel={t.members.groupNoMatches}
                onChange={setSelectedCode}
              />
              {loading && <p role="status">{t.common.loading}</p>}
              {isAdmin && settings && !loading && (
                <div className="space-y-3 rounded-lg border border-[var(--kcn-border)] p-3">
                  <h3 className="font-semibold">{t.members.groupSettingsHeading}</h3>
                  <Input
                    id="edit-group-name"
                    label={t.members.groupNameLabel}
                    value={settings.name}
                    maxLength={40}
                    onChange={(e) => setSettings({ ...settings, name: e.target.value })}
                  />
                  <VisibilityFields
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
                    onSelectedGroupCodesChange={(visibleGroupCodes) => setSettings({ ...settings, visibleGroupCodes })}
                    prefix="edit-group"
                  />
                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => void saveGroup(settings)}>{t.members.saveGroupBtn}</Button>
                    <Button type="button" variant="danger" disabled={busy || groups.length <= 1} onClick={async () => {
                      setBusy(true); setError('');
                      try { await onDeleteGroup(selectedCode); }
                      catch (err) { setError(err instanceof Error ? err.message : t.members.groupDeleteError); }
                      finally { setBusy(false); }
                    }}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      {t.members.deleteGroupBtn}
                    </Button>
                  </div>
                </div>
              )}
              {!loading && loaded && (
                <div className="space-y-3 rounded-lg border border-[var(--kcn-border)] p-3">
                  <h3 className="font-semibold">{t.members.groupMemberships}</h3>
                  <ul className="space-y-2">
                    {memberships.map((membership) => {
                      const member = members.find((item) => item.id === membership.memberId);
                      const locked = !isAdmin && (membership.groupRole === 'group_admin' || !member || member.role === 'admin');
                      return <li key={membership.memberId} className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 text-sm">{member ? `${memberName(member)} (${member.loginId})` : membership.memberId}</span>
                        <Select
                          aria-label={`${t.members.role} ${member ? memberName(member) : membership.memberId}`}
                          value={membership.groupRole}
                          disabled={busy || locked}
                          onChange={(e) => void changeMembership(membership.memberId, e.target.value as GroupRole)}
                          className="!w-auto"
                          options={[
                            ...(membership.groupRole === 'group_admin' && !isAdmin
                              ? [{ value: 'group_admin', label: roleLabel('group_admin') }]
                              : []),
                            ...availableRoles.map((role) => ({ value: role, label: roleLabel(role) })),
                          ]}
                        />
                        <Button type="button" variant="secondary" size="sm" disabled={busy || locked}
                          aria-label={`${t.members.groupRemoveMember} ${member ? memberName(member) : membership.memberId}`}
                          onClick={() => void changeMembership(membership.memberId, null)}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </li>;
                    })}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <Select
                      aria-label={t.members.groupSelectMember}
                      value={memberId}
                      onChange={(e) => setMemberId(e.target.value)}
                      className="!w-auto flex-1"
                      options={[
                        { value: '', label: t.members.groupSelectMember },
                        ...availableMembers.map((member) => ({
                          value: member.id,
                          label: `${memberName(member)} (${member.loginId})`,
                        })),
                      ]}
                    />
                    <Select
                      aria-label={t.members.role}
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as GroupRole)}
                      className="!w-auto"
                      options={availableRoles.map((role) => ({
                        value: role,
                        label: roleLabel(role),
                      }))}
                    />
                    <Button type="button" disabled={busy || !memberId} onClick={() => void changeMembership(memberId, newRole)}>
                      {t.members.groupAddMember}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-[var(--kcn-danger)]">{error}</p>}
      </div>
    </Modal>
  );
};
