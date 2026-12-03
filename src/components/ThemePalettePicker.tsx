import React, { useId } from 'react';
import { THEME_LABELS } from '../i18n/translations';
import type { Locale, ThemeId } from '../types';

const THEMES: ThemeId[] = ['dark', 'spring', 'summer', 'autumn', 'winter'];

const THEME_PALETTES: Record<
  ThemeId,
  { bg: string; mid: string; accent: string; ring: string }
> = {
  dark: {
    bg: '#141922',
    mid: '#2b374b',
    accent: '#7cc0fa',
    ring: '#4a5b75',
  },
  spring: {
    bg: '#faf8f6',
    mid: '#ebd7dc',
    accent: '#9c3d5b',
    ring: '#cbb8b4',
  },
  summer: {
    bg: '#f4f7f6',
    mid: '#cce3de',
    accent: '#196458',
    ring: '#acc6c1',
  },
  autumn: {
    bg: '#faf7f2',
    mid: '#e9d4bc',
    accent: '#9c3f1c',
    ring: '#c9b79f',
  },
  winter: {
    bg: '#f6f8fb',
    mid: '#cedbe9',
    accent: '#254878',
    ring: '#b4c4d6',
  },
};

interface ThemePalettePickerProps {
  theme: ThemeId;
  locale: Locale;
  onChangeTheme: (next: ThemeId) => void;
  ariaLabel?: string;
  compact?: boolean;
}

export const ThemePalettePicker: React.FC<ThemePalettePickerProps> = ({
  theme,
  locale,
  onChangeTheme,
  ariaLabel = 'Theme',
  compact = false,
}) => {
  const uid = useId();

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`flex items-center justify-between gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] p-1 ${
        compact ? '' : 'w-full'
      }`}
    >
      {THEMES.map((th) => {
        const active = theme === th;
        const palette = THEME_PALETTES[th];
        const label = THEME_LABELS[th][locale];
        const clipId = `${uid}-${th}`;

        return (
          <button
            key={th}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => onChangeTheme(th)}
            className={`inline-flex items-center justify-center rounded-md transition-all cursor-pointer ${
              compact ? 'w-7 h-7' : 'flex-1 h-8'
            } ${
              active
                ? 'bg-[var(--kcn-accent-soft)] ring-1 ring-[var(--kcn-accent)]'
                : 'hover:bg-[var(--kcn-surface-alt)] opacity-85 hover:opacity-100'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className={`shrink-0 transition-transform ${
                compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'
              } ${active ? 'scale-110' : ''}`}
              aria-hidden="true"
            >
              <defs>
                <clipPath id={clipId}>
                  <circle cx="12" cy="12" r="10.5" />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                <rect x="0" y="0" width="24" height="24" fill={palette.bg} />
                <polygon points="0,24 24,0 24,24" fill={palette.mid} />
                <polygon points="8,24 24,8 24,24" fill={palette.accent} />
              </g>
              <circle
                cx="12"
                cy="12"
                r="10.5"
                fill="none"
                stroke={active ? palette.accent : palette.ring}
                strokeWidth={active ? '1.75' : '1.25'}
              />
            </svg>
          </button>
        );
      })}
    </div>
  );
};
