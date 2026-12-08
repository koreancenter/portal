import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type { GroupMembership, GroupRole, GroupSettings, GroupVisibilityMode, Member, MemberGroup } from '../types';
import { maskName } from '../utils/privacy';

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

function VisibilityFields({ t, members, maskPii, mode, selected, onModeChange, onSelectedChange, prefix }: {
  t: TranslationDict;
  members: Member[];
  maskPii: boolean;
  mode: GroupVisibilityMode;
  selected: string[];
  onModeChange: (mode: GroupVisibilityMode) => void;
  onSelectedChange: (ids: string[]) => void;
  prefix: string;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={`${prefix}-visibility`} className="block text-sm font-semibold">{t.members.groupVisibility}</label>
      <select id={`${prefix}-visibility`} value={mode} onChange={(e) => onModeChange(e.target.value as GroupVisibilityMode)}
        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-2 text-sm">
        <option value="own_group">{t.members.groupVisibilityOwn}</option>
        <option value="all">{t.members.groupVisibilityAll}</option>
        <option value="custom">{t.members.groupVisibilityCustom}</option>
      </select>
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
  const [memberId, setMemberId] = useState('');
  const [newRole, setNewRole] = useState<GroupRole>('viewer');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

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
  const fieldClass = 'w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-2 text-sm';
  const buttonClass = 'rounded-lg border border-[var(--kcn-border-strong)] px-3 py-2 text-sm hover:border-[var(--kcn-accent)] disabled:opacity-50';
  const memberName = (member: Member) => maskPii ? maskName(member.fullName) : member.fullName;

  return (
    <div role="dialog" aria-modal="true" aria-label={t.members.groupModalTitle}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--kcn-border)] px-5 py-4">
          <h2 className="text-xl font-bold">{t.members.groupModalTitle}</h2>
          <button type="button" disabled={busy} onClick={onClose} aria-label={t.common.close}><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-5 overflow-y-auto p-5">
          {isAdmin && (
            <form className="space-y-3 rounded-lg border border-[var(--kcn-border)] p-3" onSubmit={async (e) => {
              e.preventDefault();
              const code = newCode.trim().toUpperCase();
              if (groups.some((group) => group.code === code)) {
                setError(t.members.groupCodeExists);
                return;
              }
              if (await saveGroup({ code, name: newName, visibilityMode: newMode, visibleMemberIds: newVisibleIds })) {
                setNewCode(''); setNewName(''); setNewMode('own_group'); setNewVisibleIds([]); setSelectedCode(code);
              }
            }}>
              <h3 className="font-semibold">{t.members.addGroupBtn}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">{t.members.groupCodeLabel}
                  <input value={newCode} maxLength={10} onChange={(e) => setNewCode(e.target.value.toUpperCase())} className={fieldClass} placeholder={t.members.groupCodePlaceholder} />
                </label>
                <label className="text-sm">{t.members.groupNameLabel}
                  <input value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} className={fieldClass} placeholder={t.members.groupNamePlaceholder} />
                </label>
              </div>
              <VisibilityFields t={t} members={members} maskPii={maskPii} mode={newMode} selected={newVisibleIds} onModeChange={setNewMode} onSelectedChange={setNewVisibleIds} prefix="new-group" />
              <button type="submit" disabled={busy} className={buttonClass}><Plus className="mr-1 inline h-4 w-4" />{t.members.addGroupBtn}</button>
            </form>
          )}
          {groups.length > 0 && (
            <div className="space-y-3">
              <label htmlFor="managed-group" className="block text-sm font-semibold">{t.members.branchCode}</label>
              <select id="managed-group" value={selectedCode} disabled={busy} onChange={(e) => setSelectedCode(e.target.value)} className={fieldClass}>
                {groups.map((group) => <option key={group.code} value={group.code}>{group.code} — {group.name}</option>)}
              </select>
              {loading && <p role="status">{t.common.loading}</p>}
              {isAdmin && settings && !loading && (
                <div className="space-y-3 rounded-lg border border-[var(--kcn-border)] p-3">
                  <label className="block text-sm">{t.members.groupNameLabel}
                    <input value={settings.name} maxLength={40} onChange={(e) => setSettings({ ...settings, name: e.target.value })} className={fieldClass} />
                  </label>
                  <VisibilityFields t={t} members={members} maskPii={maskPii} mode={settings.visibilityMode} selected={settings.visibleMemberIds}
                    onModeChange={(visibilityMode) => setSettings({ ...settings, visibilityMode })}
                    onSelectedChange={(visibleMemberIds) => setSettings({ ...settings, visibleMemberIds })} prefix="edit-group" />
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} className={buttonClass} onClick={() => void saveGroup(settings)}>{t.members.saveGroupBtn}</button>
                    <button type="button" disabled={busy || groups.length <= 1} className={buttonClass} onClick={async () => {
                      setBusy(true); setError('');
                      try { await onDeleteGroup(selectedCode); }
                      catch (err) { setError(err instanceof Error ? err.message : t.members.groupDeleteError); }
                      finally { setBusy(false); }
                    }}><Trash2 className="mr-1 inline h-4 w-4" />{t.members.deleteGroupBtn}</button>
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
                        <select aria-label={`${t.members.role} ${member ? memberName(member) : membership.memberId}`} value={membership.groupRole} disabled={busy || locked}
                          onChange={(e) => void changeMembership(membership.memberId, e.target.value as GroupRole)} className={fieldClass + ' !w-auto'}>
                          {membership.groupRole === 'group_admin' && !isAdmin && <option value="group_admin">{roleLabel('group_admin')}</option>}
                          {availableRoles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                        </select>
                        <button type="button" className={buttonClass} disabled={busy || locked}
                          aria-label={`${t.members.groupRemoveMember} ${member ? memberName(member) : membership.memberId}`}
                          onClick={() => void changeMembership(membership.memberId, null)}><Trash2 className="h-4 w-4" /></button>
                      </li>;
                    })}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <select aria-label={t.members.groupSelectMember} value={memberId} onChange={(e) => setMemberId(e.target.value)} className={fieldClass + ' !w-auto flex-1'}>
                      <option value="">{t.members.groupSelectMember}</option>
                      {availableMembers.map((member) => <option key={member.id} value={member.id}>{memberName(member)} ({member.loginId})</option>)}
                    </select>
                    <select aria-label={t.members.role} value={newRole} onChange={(e) => setNewRole(e.target.value as GroupRole)} className={fieldClass + ' !w-auto'}>
                      {availableRoles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                    </select>
                    <button type="button" disabled={busy || !memberId} className={buttonClass} onClick={() => void changeMembership(memberId, newRole)}>{t.members.groupAddMember}</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-[var(--kcn-danger)]">{error}</p>}
        </div>
        <div className="border-t border-[var(--kcn-border)] px-5 py-3 text-right">
          <button type="button" disabled={busy} onClick={onClose} className={buttonClass}>{t.common.close}</button>
        </div>
      </div>
    </div>
  );
};
