import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorState, type Editor } from '@tiptap/react';
import { ChevronDown } from 'lucide-react';
import { normalizeSafeTextColor } from '../utils/sanitize';

export const TEXT_COLOR_PRESETS = [
  '#000000', '#333333', '#525252', '#737373', '#713f12', '#78350f',
  '#991b1b', '#b91c1c', '#9a3412', '#92400e', '#854d0e', '#3f6212',
  '#166534', '#047857', '#0f766e', '#155e75', '#075985', '#1d4ed8',
  '#1e40af', '#3730a3', '#5b21b6', '#7e22ce', '#9d174d', '#9f1239',
];

function colorToHex(value: unknown): string | undefined {
  const color = normalizeSafeTextColor(value);
  return color && /^#[0-9a-f]{6}$/.test(color) ? color : undefined;
}

export interface TextColorLabels {
  textColor: string;
  automaticColor: string;
  customColor: string;
}

interface TextColorPickerProps {
  editor: Editor;
  labels: TextColorLabels;
  buttonClassName: string;
}

export const TextColorPicker: React.FC<TextColorPickerProps> = ({ editor, labels, buttonClassName }) => {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  const paletteId = useId();
  const color = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => colorToHex(currentEditor.getAttributes('textStyle').color),
  });

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = paletteRef.current?.offsetWidth ?? 208;
      const height = paletteRef.current?.offsetHeight ?? 230;
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top: rect.bottom + height + 8 <= window.innerHeight
          ? rect.bottom + 4
          : Math.max(8, rect.top - height - 4),
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !paletteRef.current?.contains(event.target as Node)) {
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
    paletteRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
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

  const applyColor = (nextColor?: string) => {
    if (nextColor) editor.chain().focus().setColor(nextColor).run();
    else editor.chain().focus().unsetColor().run();
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={buttonClassName}
        title={labels.textColor}
        aria-label={labels.textColor}
        aria-expanded={open}
        aria-controls={paletteId}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="flex flex-col items-center font-bold leading-none" aria-hidden="true">
          A<span className="mt-0.5 h-1 w-4 border border-neutral-300" style={{ backgroundColor: color || '#111827' }} />
        </span>
        <ChevronDown className="h-3 w-3" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div
          ref={paletteRef}
          id={paletteId}
          role="group"
          aria-label={labels.textColor}
          className="fixed z-[100] w-[208px] max-h-[calc(100vh-16px)] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-2 text-[var(--kcn-text)] shadow-lg"
          style={{ top: position.top, left: position.left }}
        >
          <button
            type="button"
            className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--kcn-surface-alt)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyColor()}
          >
            {labels.automaticColor}
          </button>
          <div className="grid grid-cols-6 gap-1 border-y border-[var(--kcn-border)] py-2">
            {TEXT_COLOR_PRESETS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                title={swatch}
                aria-label={`${labels.textColor} ${swatch}`}
                aria-pressed={color === swatch}
                className="h-7 w-full rounded-md border border-white/30 hover:ring-2 hover:ring-[var(--kcn-accent)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
                style={{ backgroundColor: swatch }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyColor(swatch)}
              />
            ))}
          </div>
          <label className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-[var(--kcn-surface-alt)]">
            {labels.customColor}
            <input
              type="color"
              value={color || '#111827'}
              aria-label={labels.customColor}
              onChange={(event) => applyColor(event.target.value)}
              className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>,
        document.body
      )}
    </>
  );
};
