import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import type { MemberGroup } from '../types';

interface MemberGroupSelectProps {
  id: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  groups: MemberGroup[];
  allOption?: { value: string; label: string };
  searchPlaceholder: string;
  noMatchesLabel: string;
  placementMode?: 'inline' | 'popover';
  popoverAlign?: 'left' | 'right';
  disabled?: boolean;
  onChange: (code: string) => void;
}

export const MemberGroupSelect: React.FC<MemberGroupSelectProps> = ({
  id,
  label,
  ariaLabel,
  value,
  groups,
  allOption,
  searchPlaceholder,
  noMatchesLabel,
  placementMode = 'inline',
  popoverAlign = 'left',
  disabled = false,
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

  const isAllSelected = Boolean(allOption && value === allOption.value);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items: Array<{ code: string; name: string; isAll?: boolean }> = [];
    if (allOption && (!q || allOption.label.toLowerCase().includes(q) || allOption.value.toLowerCase().includes(q))) {
      items.push({ code: allOption.value, name: allOption.label, isAll: true });
    }
    for (const g of groups) {
      if (!q || g.code.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)) {
        items.push({ code: g.code, name: g.name });
      }
    }
    return items;
  }, [allOption, groups, search]);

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
      const idx = filteredItems.findIndex((item) => item.code === value);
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
    if (disabled) return;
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
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(filteredItems.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filteredItems[activeIndex];
      if (target) handleSelect(target.code);
    }
  };

  const panelClassName =
    placementMode === 'popover'
      ? `absolute z-40 mt-1.5 w-full sm:w-[360px] ${popoverAlign === 'right' ? 'sm:right-0' : 'sm:left-0'} rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl overflow-hidden`
      : 'mt-1.5 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-xl overflow-hidden';

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label htmlFor={id} className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5">
          {label}
        </label>
      )}
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-3.5 py-2.5 text-left text-sm sm:text-[15px] text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
          placementMode === 'popover' ? 'min-h-[44px] bg-[var(--kcn-surface)]' : ''
        }`}
      >
        <span className="truncate">
          {isAllSelected && allOption ? (
            <span className="font-medium">{allOption.label}</span>
          ) : selectedGroup ? (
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
        <div className={panelClassName}>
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
            aria-label={ariaLabel || label}
            className="max-h-56 overflow-y-auto py-1 divide-y divide-[var(--kcn-border)]/40"
          >
            {filteredItems.length === 0 ? (
              <li className="px-3.5 py-3 text-sm text-[var(--kcn-text-muted)] text-center">
                {noMatchesLabel}
              </li>
            ) : (
              filteredItems.map((item, index) => {
                const isSelected = item.code === value;
                const isActive = index === activeIndex;
                return (
                  <li
                    key={item.code}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(item.code)}
                    className={`flex items-start justify-between gap-2 px-3.5 py-2 text-sm cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-text)] font-semibold'
                        : isActive
                          ? 'bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)]'
                          : 'text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)]'
                    }`}
                  >
                    <div className="min-w-0">
                      {item.isAll ? (
                        <span>{item.name}</span>
                      ) : (
                        <>
                          <span className="font-mono font-semibold">{item.code}</span>
                          <span className="text-[var(--kcn-text-muted)]"> — </span>
                          <span className="break-words">{item.name}</span>
                        </>
                      )}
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
