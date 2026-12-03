import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { Member, MemberGroup } from '../types';

interface MemberGroupsModalProps {
  t: TranslationDict;
  groups: MemberGroup[];
  members: Member[];
  onSaveGroup: (payload: { code: string; name: string }) => Promise<void>;
  onDeleteGroup: (code: string) => Promise<void>;
  onClose: () => void;
}

export const MemberGroupsModal: React.FC<MemberGroupsModalProps> = ({
  t,
  groups,
  members,
  onSaveGroup,
  onDeleteGroup,
  onClose,
}) => {
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const activeCountByGroup = (code: string) =>
    members.filter((m) => m.status !== 'anonymized' && m.branchCode === code).length;

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalizedCode = newCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);
    const trimmedName = newName.trim().slice(0, 40);
    if (!/^[A-Z0-9_-]{2,10}$/.test(normalizedCode)) {
      setError('그룹 코드는 영문 대문자/숫자 2~10자로 입력해 주세요.');
      return;
    }
    if (!trimmedName) {
      setError('그룹명을 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      await onSaveGroup({ code: normalizedCode, name: trimmedName });
      setNewCode('');
      setNewName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save group');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRename = async (code: string) => {
    setError('');
    const trimmedName = editingName.trim().slice(0, 40);
    if (!trimmedName) {
      setError('그룹명을 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      await onSaveGroup({ code, name: trimmedName });
      setEditingCode(null);
      setEditingName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename group');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (code: string) => {
    setError('');
    setBusy(true);
    try {
      await onDeleteGroup(code);
      if (editingCode === code) {
        setEditingCode(null);
        setEditingName('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete group');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.members.groupModalTitle}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-lg h-[min(560px,86vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] shadow-2xl">
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-[var(--kcn-border)] px-5 sm:px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight">{t.members.groupModalTitle}</h2>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label={t.common.close}
            title={t.common.close}
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Add New Group Form */}
        <div className="shrink-0 px-5 sm:px-6 pt-4 pb-3 border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)]/40">
          <form onSubmit={handleAddGroup} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="sm:w-32 shrink-0">
                <label
                  htmlFor="new-group-code"
                  className="block text-xs font-semibold text-[var(--kcn-text-muted)] mb-1"
                >
                  {t.members.groupCodeLabel}
                </label>
                <input
                  id="new-group-code"
                  type="text"
                  maxLength={10}
                  value={newCode}
                  onChange={(e) =>
                    setNewCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                  }
                  placeholder={t.members.groupCodePlaceholder}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 font-mono text-sm uppercase text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
              </div>
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="new-group-name"
                  className="block text-xs font-semibold text-[var(--kcn-text-muted)] mb-1"
                >
                  {t.members.groupNameLabel}
                </label>
                <input
                  id="new-group-name"
                  type="text"
                  maxLength={40}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.members.groupNamePlaceholder}
                  className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                aria-label={t.members.addGroupBtn}
                title={t.members.addGroupBtn}
                className="inline-flex items-center justify-center w-full sm:w-10 h-[38px] rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {error && (
              <p role="alert" className="text-xs font-medium text-[var(--kcn-danger)]">
                {error}
              </p>
            )}
          </form>
        </div>

        {/* Existing Groups List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4">
          <ul className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] divide-y divide-[var(--kcn-border)]">
            {groups.map((group) => {
              const count = activeCountByGroup(group.code);
              const isEditing = editingCode === group.code;
              const cannotDelete = count > 0 || groups.length <= 1;

              return (
                <li
                  key={group.code}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-mono text-xs font-bold px-2 py-1 rounded bg-[var(--kcn-surface)] border border-[var(--kcn-border-strong)] text-[var(--kcn-text)] shrink-0">
                      {group.code}
                    </span>

                    {isEditing ? (
                      <input
                        type="text"
                        aria-label={t.members.groupNameLabel}
                        maxLength={40}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveRename(group.code);
                          } else if (e.key === 'Escape') {
                            setEditingCode(null);
                            setEditingName('');
                          }
                        }}
                        className="flex-1 min-w-0 rounded-md border border-[var(--kcn-accent)] bg-[var(--kcn-surface)] px-2.5 py-1 text-sm text-[var(--kcn-text)] focus:outline-none"
                      />
                    ) : (
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--kcn-text)] truncate">
                          {group.name}
                        </div>
                        <div className="text-xs font-mono text-[var(--kcn-text-muted)] tabular-nums">
                          {count}
                          {t.members.groupMemberCountSuffix}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={t.members.saveGroupBtn}
                          title={t.members.saveGroupBtn}
                          onClick={() => handleSaveRename(group.code)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={t.common.cancel}
                          title={t.common.cancel}
                          onClick={() => {
                            setEditingCode(null);
                            setEditingName('');
                          }}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border-strong)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`${t.members.editGroupBtn} ${group.code}`}
                          title={t.members.editGroupBtn}
                          onClick={() => {
                            setError('');
                            setEditingCode(group.code);
                            setEditingName(group.name);
                          }}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy || cannotDelete}
                          title={cannotDelete ? t.members.groupInUseHint : t.members.deleteGroupBtn}
                          aria-label={`${t.members.deleteGroupBtn} ${group.code}`}
                          onClick={() => handleDelete(group.code)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-danger)] hover:border-[var(--kcn-danger)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="shrink-0 border-t border-[var(--kcn-border)] px-5 sm:px-6 py-3.5 flex justify-end bg-[var(--kcn-surface)]">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-4 py-2 text-sm font-medium text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
          >
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
};
