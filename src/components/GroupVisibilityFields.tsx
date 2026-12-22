import React, { useState } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { GroupVisibilityMode, Member, MemberGroup } from '../types';
import { filterGroupsByQuery } from '../utils/groupSummary';
import { maskName } from '../utils/privacy';
import { Select } from './ui';

interface GroupVisibilityFieldsProps {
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
}

export const GroupVisibilityFields: React.FC<GroupVisibilityFieldsProps> = ({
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
}) => {
  const [groupQuery, setGroupQuery] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const filteredGroups = filterGroupsByQuery(
    groups.filter((group) => group.code !== excludeGroupCode),
    groupQuery
  );
  const mq = memberQuery.trim().toLowerCase();
  const filteredMembers = members.filter(
    (member) =>
      !mq || member.fullName.toLowerCase().includes(mq) || member.loginId.toLowerCase().includes(mq)
  );

  const searchInputClass =
    'w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2.5 py-1.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)]';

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
        <fieldset className="rounded-lg border border-[var(--kcn-border)] px-4 pb-3 pt-2 space-y-2.5">
          <legend className="px-1.5 text-xs font-semibold">{t.members.groupVisibleMembers}</legend>
          <input
            type="text"
            value={memberQuery}
            onChange={(e) => setMemberQuery(e.target.value)}
            placeholder={t.members.groupMemberSearchPlaceholder}
            aria-label={t.members.groupMemberSearchPlaceholder}
            className={searchInputClass}
          />
          <div className="max-h-40 overflow-y-auto px-1 space-y-0.5">
            {filteredMembers.map((member) => (
              <label
                key={member.id}
                className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer hover:bg-[var(--kcn-surface-alt)] transition-colors"
              >
                <input
                  type="checkbox"
                  className="accent-[var(--kcn-accent)] shrink-0"
                  checked={selected.includes(member.id)}
                  disabled={!selected.includes(member.id) && selected.length >= 200}
                  onChange={(e) =>
                    onSelectedChange(
                      e.target.checked
                        ? [...selected, member.id]
                        : selected.filter((id) => id !== member.id)
                    )
                  }
                />
                <span>
                  {maskPii ? maskName(member.fullName) : member.fullName} ({member.loginId})
                </span>
              </label>
            ))}
          </div>
          <p className="text-xs text-[var(--kcn-text-muted)] px-1">{t.members.groupVisibleLimit}</p>
        </fieldset>
      )}
      {mode === 'selected_groups' && (
        <fieldset className="rounded-lg border border-[var(--kcn-border)] px-4 pb-3 pt-2 space-y-2.5">
          <legend className="px-1.5 text-xs font-semibold">{t.members.groupVisibleGroups}</legend>
          <input
            type="text"
            value={groupQuery}
            onChange={(e) => setGroupQuery(e.target.value)}
            placeholder={t.members.groupSearchPlaceholder}
            aria-label={t.members.groupSearchPlaceholder}
            className={searchInputClass}
          />
          <div className="max-h-40 overflow-y-auto px-1 space-y-0.5">
            {filteredGroups.length === 0 ? (
              <p className="py-2 text-center text-xs text-[var(--kcn-text-muted)]">
                {t.members.groupNoMatches}
              </p>
            ) : (
              filteredGroups.map((group) => (
                <label
                  key={group.code}
                  className="flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer hover:bg-[var(--kcn-surface-alt)] transition-colors"
                >
                  <input
                    type="checkbox"
                    className="mt-1 accent-[var(--kcn-accent)] shrink-0"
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
          <p className="text-xs text-[var(--kcn-text-muted)] px-1">{t.members.groupVisibleGroupsLimit}</p>
        </fieldset>
      )}
    </div>
  );
};
