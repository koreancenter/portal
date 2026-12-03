import React from 'react';
import { Hash, Plus, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { Member, MemberGroup, SecurityLevel } from '../types';

const PRESET_DOCUMENT_TAGS = [
  'Urgent',
  'Meeting Minutes',
  'Confidential',
  'Notice',
  'Cooperation',
] as const;

interface ComposerMetadataPanelProps {
  t: TranslationDict;
  groups: MemberGroup[];
  docNumber: string;
  branchCode: string;
  securityLevel: SecurityLevel;
  category: string;
  senderName: string;
  senderOrg: string;
  recipientOrg: string;
  recipientName: string;
  recipientEmail: string;
  ccLine: string;
  tags: string[];
  tagInput: string;
  approvableMembers: Member[];
  selectedApproverIds: string[];
  onChangeDocNumber: (v: string) => void;
  onAutoNumber: (nextBranch?: string) => void;
  onChangeBranchCode: (v: string) => void;
  onChangeSecurityLevel: (v: SecurityLevel) => void;
  onChangeCategory: (v: string) => void;
  onChangeSenderName: (v: string) => void;
  onChangeSenderOrg: (v: string) => void;
  onChangeRecipientOrg: (v: string) => void;
  onChangeRecipientName: (v: string) => void;
  onChangeRecipientEmail: (v: string) => void;
  onChangeCcLine: (v: string) => void;
  onChangeTagInput: (v: string) => void;
  onAddTag: () => void;
  onTogglePresetTag: (preset: string) => void;
  onRemoveTag: (tag: string) => void;
  onToggleApprover: (memberId: string) => void;
}

export const ComposerMetadataPanel: React.FC<ComposerMetadataPanelProps> = ({
  t,
  groups,
  docNumber,
  branchCode,
  securityLevel,
  category,
  senderName,
  senderOrg,
  recipientOrg,
  recipientName,
  recipientEmail,
  ccLine,
  tags,
  tagInput,
  approvableMembers,
  selectedApproverIds,
  onChangeDocNumber,
  onAutoNumber,
  onChangeBranchCode,
  onChangeSecurityLevel,
  onChangeCategory,
  onChangeSenderName,
  onChangeSenderOrg,
  onChangeRecipientOrg,
  onChangeRecipientName,
  onChangeRecipientEmail,
  onChangeCcLine,
  onChangeTagInput,
  onAddTag,
  onTogglePresetTag,
  onRemoveTag,
  onToggleApprover,
}) => {
  return (
    <div className="xl:col-span-4 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4 sm:p-6 space-y-4">
      <div>
        <label htmlFor="c-docnumber" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.docNumber}
        </label>
        <div className="flex gap-2">
          <input
            id="c-docnumber"
            type="text"
            value={docNumber ?? ''}
            onChange={(e) => onChangeDocNumber(e.target.value)}
            className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 font-mono text-sm tabular-nums text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
          <button
            type="button"
            onClick={() => onAutoNumber()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2.5 text-sm font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Hash className="w-4 h-4" />
            <span>{t.composer.autoNumberBtn}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="c-branch" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.branch}
          </label>
          <select
            id="c-branch"
            value={branchCode ?? groups[0]?.code ?? 'HQ'}
            onChange={(e) => {
              onChangeBranchCode(e.target.value);
              onAutoNumber(e.target.value);
            }}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            {groups.map((g) => (
              <option key={g.code} value={g.code}>
                {g.code} ({g.name})
              </option>
            ))}
            {branchCode && !groups.some((g) => g.code === branchCode) && (
              <option value={branchCode}>{branchCode}</option>
            )}
          </select>
        </div>

        <div>
          <label htmlFor="c-sec" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.securityLevel}
          </label>
          <select
            id="c-sec"
            value={securityLevel ?? 'internal'}
            onChange={(e) => onChangeSecurityLevel(e.target.value as SecurityLevel)}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          >
            <option value="public">{t.documents.secPublic}</option>
            <option value="internal">{t.documents.secInternal}</option>
            <option value="confidential">{t.documents.secConfidential}</option>
            <option value="restricted">{t.documents.secRestricted}</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="c-cat" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.category}
          </label>
          <input
            id="c-cat"
            type="text"
            value={category ?? ''}
            onChange={(e) => onChangeCategory(e.target.value)}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>
        <div>
          <label htmlFor="c-sender-name" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.senderName}
          </label>
          <input
            id="c-sender-name"
            type="text"
            value={senderName ?? ''}
            onChange={(e) => onChangeSenderName(e.target.value)}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>
      </div>

      <div>
        <label htmlFor="c-sender-org" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.senderOrg}
        </label>
        <input
          id="c-sender-org"
          type="text"
          value={senderOrg ?? ''}
          onChange={(e) => onChangeSenderOrg(e.target.value)}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div>
        <label htmlFor="c-recip-org" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.recipientOrg}
        </label>
        <input
          id="c-recip-org"
          type="text"
          value={recipientOrg ?? ''}
          onChange={(e) => onChangeRecipientOrg(e.target.value)}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="c-recip-name" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.recipientName}
          </label>
          <input
            id="c-recip-name"
            type="text"
            value={recipientName ?? ''}
            onChange={(e) => onChangeRecipientName(e.target.value)}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>
        <div>
          <label htmlFor="c-recip-email" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.recipientEmail}
          </label>
          <input
            id="c-recip-email"
            type="email"
            value={recipientEmail ?? ''}
            onChange={(e) => onChangeRecipientEmail(e.target.value)}
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>
      </div>

      <div>
        <label htmlFor="c-cc" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.ccLine}
        </label>
        <input
          id="c-cc"
          type="text"
          value={ccLine ?? ''}
          onChange={(e) => onChangeCcLine(e.target.value)}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      {/* Document Tags */}
      <div className="border-t border-[var(--kcn-border-strong)] pt-4 space-y-3">
        <label htmlFor="c-tag-input" className="block text-sm font-semibold text-[var(--kcn-text)]">
          {t.composer.tagsLabel}
        </label>

        <div className="flex gap-2">
          <input
            id="c-tag-input"
            type="text"
            value={tagInput ?? ''}
            onChange={(e) => onChangeTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                onAddTag();
              }
            }}
            placeholder={t.composer.tagsPlaceholder}
            className="flex-1 min-w-0 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
          <button
            type="button"
            onClick={onAddTag}
            disabled={!tagInput.trim()}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-3 py-2 text-sm font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t.composer.addTagBtn}</span>
          </button>
        </div>

        {/* Quick-select preset tags */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.composer.tagsLabel}>
          {PRESET_DOCUMENT_TAGS.map((preset) => {
            const active = tags.some((item) => item.toLowerCase() === preset.toLowerCase());
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => onTogglePresetTag(preset)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                    : 'border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)]'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        {/* Active custom & selected tags with explicit remove button */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => onRemoveTag(tag)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-accent-soft)] px-2.5 py-1 text-xs font-mono text-[var(--kcn-text)] hover:border-[var(--kcn-danger)] hover:text-[var(--kcn-danger)] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>#{tag}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Electronic Approval Line Selector */}
      <div className="border-t border-[var(--kcn-border-strong)] pt-4 space-y-2.5">
        <div className="text-sm font-semibold text-[var(--kcn-text)]">
          {t.composer.approversLabel}
        </div>
        <div className="space-y-1.5">
          {approvableMembers.map((m) => (
            <label
              key={m.id}
              className="flex items-center justify-between gap-2 text-sm text-[var(--kcn-text)] cursor-pointer py-1"
            >
              <span className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={selectedApproverIds.includes(m.id)}
                  onChange={() => onToggleApprover(m.id)}
                  className="w-4 h-4 rounded border-[var(--kcn-border-strong)] accent-[var(--kcn-accent)] cursor-pointer"
                />
                <span>
                  {m.fullName} ({m.title || m.branchCode})
                </span>
              </span>
              <span className="font-mono text-xs text-[var(--kcn-text-subtle)]">
                {m.branchCode}
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
};
