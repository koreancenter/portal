import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import type { MemberGroup } from '../types';

interface MemberGroupSelectProps {
  id: string;
  label: string;
  value: string;
  groups: MemberGroup[];
  searchPlaceholder: string;
  noMatchesLabel: string;
  onChange: (code: string) => void;
}

export const MemberGroupSelect: React.FC<MemberGroupSelectProps> = ({
  id,
  label,
  value,
  groups,
  searchPlaceholder,
  noMatchesLabel,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.code === value),
    [groups, value]
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.code.toLowerCase().includes(q) ||
        g.name.toLowerCase().includes(q)
    );
  }, [groups, search]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  useEffect(() => {
    if (open) {
      const idx = filteredGroups.findIndex((g) => g.code === value);
      setActiveIndex(idx >= 0 ? idx : 0);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else {
      setSearch('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLLIElement>(`[data-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleSelect = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(filteredGroups.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filteredGroups[activeIndex];
      if (target) handleSelect(target.code);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
        {label}
      </label>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-left text-sm sm:text-[15px] text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40 cursor-pointer"
      >
        <span className="truncate">
          {selectedGroup ? (
            <>
              <span className="font-mono font-semibold">{selectedGroup.code}</span>
              <span className="text-[var(--kcn-text-muted)]"> — </span>
              <span>{selectedGroup.name}</span>
            </>
          ) : (
            value
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[var(--kcn-text-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-1.5 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-xl overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2">
            <Search className="w-4 h-4 shrink-0 text-[var(--kcn-text-subtle)]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none"
            />
          </div>

          <ul
            ref={listRef}
            id={`${id}-listbox`}
            role="listbox"
            aria-label={label}
            className="max-h-56 overflow-y-auto py-1 divide-y divide-[var(--kcn-border)]/40"
          >
            {filteredGroups.length === 0 ? (
              <li className="px-3.5 py-3 text-sm text-[var(--kcn-text-muted)] text-center">
                {noMatchesLabel}
              </li>
            ) : (
              filteredGroups.map((g, index) => {
                const isSelected = g.code === value;
                const isActive = index === activeIndex;
                return (
                  <li
                    key={g.code}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(g.code)}
                    className={`flex items-start justify-between gap-2 px-3.5 py-2 text-sm cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-text)] font-semibold'
                        : isActive
                          ? 'bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)]'
                          : 'text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold">{g.code}</span>
                      <span className="text-[var(--kcn-text-muted)]"> — </span>
                      <span className="break-words">{g.name}</span>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 shrink-0 mt-0.5 text-[var(--kcn-accent)]" aria-hidden="true" />
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
