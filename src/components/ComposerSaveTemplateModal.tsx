import React from 'react';
import type { TranslationDict } from '../i18n/translations';

interface ComposerSaveTemplateModalProps {
  t: TranslationDict;
  templateName: string;
  templateDesc: string;
  busy: boolean;
  onChangeName: (v: string) => void;
  onChangeDesc: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ComposerSaveTemplateModal: React.FC<ComposerSaveTemplateModalProps> = ({
  t,
  templateName,
  templateDesc,
  busy,
  onChangeName,
  onChangeDesc,
  onSubmit,
  onClose,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.composer.saveTemplateBtn}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md h-[min(360px,85vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl"
      >
        <div className="shrink-0 border-b border-[var(--kcn-border)] px-6 py-4">
          <h2 className="text-xl font-bold tracking-tight text-[var(--kcn-text)]">
            {t.composer.saveTemplateBtn}
          </h2>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <label htmlFor="tpl-name" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
              {t.composer.templateNamePrompt} *
            </label>
            <input
              id="tpl-name"
              type="text"
              required
              value={templateName}
              onChange={(e) => onChangeName(e.target.value)}
              placeholder="예: 자카르타 지부 정기 협조 공문"
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
            />
          </div>
          <div>
            <label htmlFor="tpl-desc" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
              설명
            </label>
            <input
              id="tpl-desc"
              type="text"
              value={templateDesc}
              onChange={(e) => onChangeDesc(e.target.value)}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm sm:text-[15px] text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
            />
          </div>
        </div>
        <div className="shrink-0 border-t border-[var(--kcn-border)] px-6 py-4 flex justify-end gap-3 bg-[var(--kcn-surface)]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] px-4 py-2 text-sm font-medium text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[var(--kcn-accent)] px-5 py-2 text-sm font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {t.common.save}
          </button>
        </div>
      </form>
    </div>
  );
};
