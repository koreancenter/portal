import React from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { DocumentDesign, DocumentFontStyle, DocumentHeaderStyle } from '../types';

interface ComposerDesignPanelProps {
  t: TranslationDict;
  design: DocumentDesign;
  onChangeDesign: React.Dispatch<React.SetStateAction<DocumentDesign>>;
}

export const ComposerDesignPanel: React.FC<ComposerDesignPanelProps> = ({
  t,
  design,
  onChangeDesign,
}) => {
  return (
    <div className="xl:col-span-4 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-4 sm:p-6 space-y-4">
      <div>
        <label htmlFor="d-style" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designHeaderStyle}
        </label>
        <select
          id="d-style"
          value={design.headerStyle ?? 'standard'}
          onChange={(e) =>
            onChangeDesign((prev) => ({ ...prev, headerStyle: e.target.value as DocumentHeaderStyle }))
          }
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        >
          <option value="standard">{t.composer.styleStandard}</option>
          <option value="diplomatic">{t.composer.styleDiplomatic}</option>
          <option value="minimal">{t.composer.styleMinimal}</option>
        </select>
      </div>

      <div>
        <label htmlFor="d-font" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designFont}
        </label>
        <select
          id="d-font"
          value={design.fontStyle ?? 'sans'}
          onChange={(e) =>
            onChangeDesign((prev) => ({ ...prev, fontStyle: e.target.value as DocumentFontStyle }))
          }
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        >
          <option value="sans">{t.composer.fontSans}</option>
          <option value="serif">{t.composer.fontSerif}</option>
        </select>
      </div>

      <div>
        <label htmlFor="d-orgtitle" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designOrgTitle}
        </label>
        <input
          id="d-orgtitle"
          type="text"
          value={design.organizationTitle ?? ''}
          onChange={(e) => onChangeDesign((prev) => ({ ...prev, organizationTitle: e.target.value }))}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div>
        <label htmlFor="d-orgsub" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designOrgSub}
        </label>
        <input
          id="d-orgsub"
          type="text"
          value={design.organizationSubtitle ?? ''}
          onChange={(e) => onChangeDesign((prev) => ({ ...prev, organizationSubtitle: e.target.value }))}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div>
        <label htmlFor="d-addr" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designAddress}
        </label>
        <input
          id="d-addr"
          type="text"
          value={design.addressLine ?? ''}
          onChange={(e) => onChangeDesign((prev) => ({ ...prev, addressLine: e.target.value }))}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div>
        <label htmlFor="d-contact" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {t.composer.designContact}
        </label>
        <input
          id="d-contact"
          type="text"
          value={design.contactLine ?? ''}
          onChange={(e) => onChangeDesign((prev) => ({ ...prev, contactLine: e.target.value }))}
          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
        />
      </div>

      <div className="border-t border-[var(--kcn-border-strong)] pt-4 space-y-4">
        <label className="flex items-center gap-2.5 text-sm font-medium text-[var(--kcn-text)] cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(design.showSeal)}
            onChange={(e) => onChangeDesign((prev) => ({ ...prev, showSeal: e.target.checked }))}
            className="w-4 h-4 rounded border-[var(--kcn-border-strong)] accent-[var(--kcn-accent)] cursor-pointer"
          />
          <span>{t.composer.designSeal}</span>
        </label>

        {design.showSeal && (
          <div>
            <label htmlFor="d-seallabel" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
              {t.composer.designSealLabel}
            </label>
            <input
              id="d-seallabel"
              type="text"
              value={design.sealLabel ?? ''}
              onChange={(e) => onChangeDesign((prev) => ({ ...prev, sealLabel: e.target.value }))}
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
            />
          </div>
        )}

        <div>
          <label htmlFor="d-wm" className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
            {t.composer.designWatermark}
          </label>
          <input
            id="d-wm"
            type="text"
            value={design.watermarkText ?? ''}
            onChange={(e) => onChangeDesign((prev) => ({ ...prev, watermarkText: e.target.value }))}
            placeholder="예: CONFIDENTIAL · 대외비"
            className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
          />
        </div>
      </div>
    </div>
  );
};
