import type { Locale } from '../types';

export function DocumentLanguageSwitcher({ languages, selected, label, onSelect }: {
  languages: Locale[];
  selected: Locale;
  label: string;
  onSelect: (language: Locale) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {languages.map((language) => (
        <button key={language} type="button" aria-pressed={selected === language} onClick={() => onSelect(language)}
          className={`rounded-full border px-3 py-1 text-sm ${selected === language ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]' : 'border-[var(--kcn-border-strong)]'}`}>
          {language.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
