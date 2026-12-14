import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorState, type Editor } from '@tiptap/react';
import { Check, ChevronDown, List, ListOrdered } from 'lucide-react';
import type { Locale } from '../types';
import {
  BULLET_LIST_STYLES,
  ORDERED_LIST_STYLES,
  type BulletListStyle,
  type OrderedListStyle,
} from '../utils/documentLists';
import {
  applyBulletListStyle,
  applyOrderedListStyle,
  getActiveBulletListStyle,
  getActiveOrderedListStyle,
  getInnermostListType,
  toggleBulletListWithStyle,
  toggleOrderedListWithStyle,
} from './ListStyleExtension';

export interface ListStyleLabels {
  bulletList: string;
  orderedList: string;
  bulletMenu: string;
  orderedMenu: string;
  decreaseIndent: string;
  increaseIndent: string;
  orderedPresets: Record<OrderedListStyle, string>;
  bulletPresets: Record<BulletListStyle, string>;
}

interface PresetPreviewSpec<T extends string> {
  id: T;
  levels: readonly [string, string, string];
}

const ORDERED_PRESET_PREVIEWS: readonly PresetPreviewSpec<OrderedListStyle>[] = [
  { id: 'ko-official', levels: ['1.', '가.', '1)'] },
  { id: 'id-official', levels: ['1.', 'a.', '1)'] },
  { id: 'roman-alpha', levels: ['I.', 'A.', '1.'] },
  { id: 'decimal-outline', levels: ['1.', '1.1.', '1.1.1.'] },
];

const BULLET_PRESET_PREVIEWS: readonly PresetPreviewSpec<BulletListStyle>[] = [
  { id: 'disc-circle-square', levels: ['•', '◦', '▪'] },
  { id: 'square-circle-dash', levels: ['▪', '◦', '–'] },
  { id: 'dash-arrow', levels: ['–', '▸', '·'] },
];

interface SplitListMenuProps<T extends string> {
  kind: 'bullet' | 'ordered';
  active: boolean;
  activePreset: T;
  paperMode: boolean;
  mainLabel: string;
  menuLabel: string;
  presets: readonly PresetPreviewSpec<T>[];
  presetLabels: Record<T, string>;
  onToggleMain: () => void;
  onSelectPreset: (preset: T) => void;
}

function SplitListMenu<T extends string>({
  kind,
  active,
  activePreset,
  paperMode,
  mainLabel,
  menuLabel,
  presets,
  presetLabels,
  onToggleMain,
  onSelectPreset,
}: SplitListMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = groupRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = menuRef.current?.offsetWidth ?? 264;
      const height = menuRef.current?.offsetHeight ?? 240;
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top:
          rect.bottom + height + 8 <= window.innerHeight
            ? rect.bottom + 4
            : Math.max(8, rect.top - height - 4),
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!groupRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    reposition();
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const baseActiveClass = paperMode
    ? 'bg-neutral-900 text-white'
    : 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]';
  const baseIdleClass = paperMode
    ? 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950'
    : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface)] hover:text-[var(--kcn-text)]';

  const mainBtnClass = paperMode
    ? `inline-flex items-center justify-center rounded-l-md w-7 h-7 transition-colors cursor-pointer shrink-0 ${
        active ? baseActiveClass : baseIdleClass
      }`
    : `inline-flex items-center justify-center rounded-l-md min-w-[34px] min-h-[38px] sm:min-w-0 sm:min-h-0 pl-2.5 pr-1.5 py-2 text-sm transition-colors cursor-pointer shrink-0 ${
        active ? baseActiveClass : baseIdleClass
      }`;

  const chevronBtnClass = paperMode
    ? `inline-flex items-center justify-center rounded-r-md w-4 h-7 transition-colors cursor-pointer shrink-0 ${
        active || open ? baseActiveClass : baseIdleClass
      }`
    : `inline-flex items-center justify-center rounded-r-md min-h-[38px] sm:min-h-0 px-1 py-2 text-sm transition-colors cursor-pointer shrink-0 ${
        active || open ? baseActiveClass : baseIdleClass
      }`;

  return (
    <>
      <div ref={groupRef} className="inline-flex items-center shrink-0">
        <button
          type="button"
          title={mainLabel}
          aria-label={mainLabel}
          aria-pressed={active}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleMain}
          className={mainBtnClass}
        >
          {kind === 'bullet' ? (
            <List className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
        <button
          ref={triggerRef}
          type="button"
          title={menuLabel}
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((current) => !current)}
          className={chevronBtnClass}
        >
          <ChevronDown className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={menuLabel}
            className="fixed z-[100] w-[264px] max-h-[calc(100vh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-1.5 text-[var(--kcn-text)] shadow-2xl space-y-1"
            style={{ top: position.top, left: position.left }}
          >
            {presets.map((preset) => {
              const isSelected = active && activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onSelectPreset(preset.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)] ${
                    isSelected
                      ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-text)]'
                      : 'border-transparent hover:bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)]'
                  }`}
                >
                  {/* Mini 3-level hierarchy preview */}
                  <span
                    aria-hidden="true"
                    className="flex flex-col justify-center gap-0.5 w-16 shrink-0 rounded border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-1.5 py-1 font-mono text-[10px] leading-tight text-[var(--kcn-text)]"
                  >
                    <span className="flex items-center gap-1">
                      <span className="shrink-0">{preset.levels[0]}</span>
                      <span className="h-[2px] flex-1 rounded-full bg-[var(--kcn-border-strong)]" />
                    </span>
                    <span className="flex items-center gap-1 pl-2">
                      <span className="shrink-0">{preset.levels[1]}</span>
                      <span className="h-[2px] flex-1 rounded-full bg-[var(--kcn-border-strong)]" />
                    </span>
                    <span className="flex items-center gap-1 pl-4">
                      <span className="shrink-0">{preset.levels[2]}</span>
                      <span className="h-[2px] flex-1 rounded-full bg-[var(--kcn-border-strong)]" />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 text-xs font-medium leading-snug">
                    {presetLabels[preset.id]}
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 shrink-0 text-[var(--kcn-accent)]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

interface OrderedListSplitButtonProps {
  editor: Editor;
  contentLanguage?: Locale;
  paperMode: boolean;
  labels: ListStyleLabels;
}

export const OrderedListSplitButton: React.FC<OrderedListSplitButtonProps> = ({
  editor,
  contentLanguage,
  paperMode,
  labels,
}) => {
  const { active, activePreset } = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      active: getInnermostListType(currentEditor) === 'orderedList',
      activePreset: getActiveOrderedListStyle(currentEditor, contentLanguage),
    }),
  });

  const presets = ORDERED_PRESET_PREVIEWS.filter((p) => ORDERED_LIST_STYLES.includes(p.id));

  return (
    <SplitListMenu
      kind="ordered"
      active={active}
      activePreset={activePreset}
      paperMode={paperMode}
      mainLabel={labels.orderedList}
      menuLabel={labels.orderedMenu}
      presets={presets}
      presetLabels={labels.orderedPresets}
      onToggleMain={() => toggleOrderedListWithStyle(editor, activePreset)}
      onSelectPreset={(preset) => applyOrderedListStyle(editor, preset)}
    />
  );
};

interface BulletListSplitButtonProps {
  editor: Editor;
  paperMode: boolean;
  labels: ListStyleLabels;
}

export const BulletListSplitButton: React.FC<BulletListSplitButtonProps> = ({
  editor,
  paperMode,
  labels,
}) => {
  const { active, activePreset } = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      active: getInnermostListType(currentEditor) === 'bulletList',
      activePreset: getActiveBulletListStyle(currentEditor),
    }),
  });

  const presets = BULLET_PRESET_PREVIEWS.filter((p) => BULLET_LIST_STYLES.includes(p.id));

  return (
    <SplitListMenu
      kind="bullet"
      active={active}
      activePreset={activePreset}
      paperMode={paperMode}
      mainLabel={labels.bulletList}
      menuLabel={labels.bulletMenu}
      presets={presets}
      presetLabels={labels.bulletPresets}
      onToggleMain={() => toggleBulletListWithStyle(editor, activePreset)}
      onSelectPreset={(preset) => applyBulletListStyle(editor, preset)}
    />
  );
};
