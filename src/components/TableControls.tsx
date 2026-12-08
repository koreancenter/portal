import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorState, type Editor } from '@tiptap/react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, PanelLeft, PanelTop, Rows3,
  Table as TableIcon, TableCellsMerge, TableCellsSplit, TableProperties, Trash2, X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';

export type TableLabels = TranslationDict['composer']['table'];

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function getTableBubblePosition(
  bounds: Bounds,
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number } | null {
  const leftEdge = Math.max(0, bounds.left);
  const rightEdge = Math.min(viewport.width, bounds.right);
  const topEdge = Math.max(0, bounds.top);
  const bottomEdge = Math.min(viewport.height, bounds.bottom);
  if (leftEdge >= rightEdge || topEdge >= bottomEdge) return null;
  const left = Math.max(8, Math.min((leftEdge + rightEdge - menu.width) / 2, viewport.width - menu.width - 8));
  const top = topEdge >= menu.height + 8
    ? topEdge - menu.height - 4
    : Math.min(bottomEdge + 4, viewport.height - menu.height - 8);
  return { left, top: Math.max(8, top) };
}

const GROUPS = [
  {
    label: 'rows',
    actions: [
      { label: 'rowBefore', command: 'addRowBefore', icon: Rows3, marker: ArrowUp },
      { label: 'rowAfter', command: 'addRowAfter', icon: Rows3, marker: ArrowDown },
      { label: 'deleteRow', command: 'deleteRow', icon: Rows3, marker: X },
    ],
  },
  {
    label: 'columns',
    actions: [
      { label: 'columnBefore', command: 'addColumnBefore', icon: Columns3, marker: ArrowLeft },
      { label: 'columnAfter', command: 'addColumnAfter', icon: Columns3, marker: ArrowRight },
      { label: 'deleteColumn', command: 'deleteColumn', icon: Columns3, marker: X },
    ],
  },
  {
    label: 'cells',
    actions: [
      { label: 'merge', command: 'mergeCells', icon: TableCellsMerge },
      { label: 'split', command: 'splitCell', icon: TableCellsSplit },
      { label: 'headerRow', command: 'toggleHeaderRow', icon: PanelTop },
      { label: 'headerColumn', command: 'toggleHeaderColumn', icon: PanelLeft },
      { label: 'headerCell', command: 'toggleHeaderCell', icon: TableProperties },
      { label: 'deleteTable', command: 'deleteTable', icon: Trash2 },
    ],
  },
] as const;

interface TableControlsProps {
  editor: Editor;
  labels: TableLabels;
  paperMode: boolean;
}

export const TableInsertButton: React.FC<{
  editor: Editor;
  label: string;
  className: string;
}> = ({ editor, label, className }) => {
  const inTable = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => currentEditor.isActive('table'),
  });

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={inTable}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
      className={`${className} disabled:cursor-not-allowed disabled:opacity-40`}
    >
      <TableIcon className="w-3.5 h-3.5" />
    </button>
  );
};

export const TableControls: React.FC<TableControlsProps> = ({ editor, labels, paperMode }) => {
  const mergeHintId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(editor.isFocused);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => {
      const { $from } = currentEditor.state.selection;
      let cellPos: number | null = null;
      for (let depth = $from.depth; depth > 0; depth--) {
        if ($from.node(depth).type.name === 'tableCell' || $from.node(depth).type.name === 'tableHeader') {
          cellPos = $from.before(depth);
          break;
        }
      }
      return {
        cellPos,
        available: GROUPS.map((group) =>
          group.actions.map((action) => currentEditor.can()[action.command]())
        ),
      };
    },
  });

  useLayoutEffect(() => {
    const handleFocus = (event: Event) => {
      const target = event.target;
      if (target instanceof Node) {
        setActive(editor.view.dom.contains(target) || !!menuRef.current?.contains(target));
      }
    };
    const handleTransaction = () => {
      if (editor.isFocused) setActive(true);
    };
    document.addEventListener('focusin', handleFocus);
    document.addEventListener('pointerdown', handleFocus);
    editor.on('focus', handleTransaction);
    editor.on('transaction', handleTransaction);
    return () => {
      document.removeEventListener('focusin', handleFocus);
      document.removeEventListener('pointerdown', handleFocus);
      editor.off('focus', handleTransaction);
      editor.off('transaction', handleTransaction);
    };
  }, [editor]);

  useLayoutEffect(() => {
    const cellPos = state.cellPos;
    if (!active || cellPos === null) return;
    const reposition = () => {
      const cell = editor.view.nodeDOM(cellPos);
      const menu = menuRef.current;
      if (!(cell instanceof HTMLElement) || !menu) return;
      const rect = cell.getBoundingClientRect();
      const bounds: Bounds = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      for (let parent = cell.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const parentRect = parent.getBoundingClientRect();
        if (/^(auto|scroll|hidden|clip)$/.test(style.overflowX)) {
          bounds.left = Math.max(bounds.left, parentRect.left);
          bounds.right = Math.min(bounds.right, parentRect.right);
        }
        if (/^(auto|scroll|hidden|clip)$/.test(style.overflowY)) {
          bounds.top = Math.max(bounds.top, parentRect.top);
          bounds.bottom = Math.min(bounds.bottom, parentRect.bottom);
        }
      }
      const next = getTableBubblePosition(
        bounds,
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setPosition((previous) =>
        previous?.left === next?.left && previous?.top === next?.top ? previous : next
      );
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    editor.on('transaction', reposition);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reposition);
    let ancestor: HTMLElement | null = editor.view.dom;
    while (observer && ancestor && ancestor !== document.body) {
      observer.observe(ancestor);
      ancestor = ancestor.parentElement;
    }
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      editor.off('transaction', reposition);
      observer?.disconnect();
    };
  }, [editor, active, state.cellPos]);

  if (!active || state.cellPos === null) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="toolbar"
      aria-label={labels.toolbar}
      className={`fixed z-[100] flex w-max max-h-[calc(100vh-16px)] max-w-[calc(100vw-16px)] flex-wrap items-center gap-1 overflow-y-auto rounded-lg border p-1 shadow-lg ${
        paperMode
          ? 'border-neutral-300 bg-white text-neutral-700'
          : 'border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] text-[var(--kcn-text)]'
      }`}
      style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? 'visible' : 'hidden' }}
    >
      {GROUPS.map((group, groupIndex) => (
        <div key={group.label} role="group" aria-label={labels[group.label]} className={`flex max-w-full flex-wrap items-center gap-0.5 ${groupIndex ? 'border-l border-[var(--kcn-border)] pl-1' : ''}`}>
          {group.actions.map((action, actionIndex) => (
            <button
              key={action.command}
              type="button"
              title={action.label === 'merge' ? `${labels.merge} — ${labels.mergeHint}` : labels[action.label]}
              aria-label={labels[action.label]}
              aria-describedby={action.label === 'merge' ? mergeHintId : undefined}
              disabled={!state.available[groupIndex][actionIndex]}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus()[action.command]().run()}
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)] ${
                paperMode
                  ? 'hover:bg-neutral-200'
                  : 'hover:bg-[var(--kcn-surface-alt)]'
              }`}
            >
              <action.icon className="h-4 w-4" aria-hidden="true" />
              {'marker' in action && <action.marker className={`absolute bottom-0 right-0 h-3 w-3 rounded-sm ${paperMode ? 'bg-white' : 'bg-[var(--kcn-surface)]'}`} aria-hidden="true" />}
            </button>
          ))}
        </div>
      ))}
      <span id={mergeHintId} className="sr-only">{labels.mergeHint}</span>
    </div>,
    document.body
  );
};
