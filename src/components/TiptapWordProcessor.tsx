import React, { forwardRef, useEffect, useImperativeHandle } from 'react';
import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Color from '@tiptap/extension-color';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Placeholder from '@tiptap/extension-placeholder';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';

import { TRANSLATIONS } from '../i18n/translations';
import type { DocumentFontStyle, Locale } from '../types';
import { formatDictationInsertion } from '../utils/speechDictation';
import { getOfficialDocFontClass } from './OfficialDocChrome';
import { TextColorPicker, type TextColorLabels } from './TextColorPicker';
import { TableControls, TableInsertButton, type TableLabels } from './TableControls';
import { TabSpaces } from './TabSpaces';
import { DocumentListStyle } from './ListStyleExtension';
import {
  BulletListSplitButton,
  OrderedListSplitButton,
  type ListStyleLabels,
} from './ListStyleMenu';

const INDENT_STEP_REM = 1.5;
const MAX_INDENT_LEVEL = 8;

const BlockIndent = Extension.create({
  name: 'blockIndent',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'listItem', 'blockquote'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const marginLeft = Number.parseFloat(element.style.marginLeft);
              if (!Number.isFinite(marginLeft)) return 0;
              return Math.min(MAX_INDENT_LEVEL, Math.max(0, Math.round(marginLeft / INDENT_STEP_REM)));
            },
            renderHTML: (attributes) => {
              const indent = Number(attributes.indent) || 0;
              return indent > 0
                ? { style: `margin-left: ${Math.min(MAX_INDENT_LEVEL, indent) * INDENT_STEP_REM}rem` }
                : {};
            },
          },
        },
      },
    ];
  },
});

const EntityLink = Mark.create({
  name: 'entityLink',
  inclusive: false,
  addAttributes() {
    return {
      href: { default: null },
      'data-entity-kind': { default: null },
      'data-entity-id': { default: null },
      class: { default: 'kcn-entity-link' },
    };
  },
  parseHTML() {
    return [{ tag: 'a[data-entity-kind]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes({ class: 'kcn-entity-link' }, HTMLAttributes), 0];
  },
});

export interface TiptapWordProcessorHandle {
  insertText: (text: string) => void;
  insertHtml: (html: string) => void;
}

interface TiptapWordProcessorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder: string;
  fontStyle: DocumentFontStyle;
  paperMode?: boolean;
  contentLanguage?: Locale;
  toolbarRight?: React.ReactNode;
  onSlashTrigger?: () => void;
  colorLabels: TextColorLabels;
  tableLabels: TableLabels;
  listLabels?: ListStyleLabels;
}

export const TiptapWordProcessor = forwardRef<TiptapWordProcessorHandle, TiptapWordProcessorProps>(
  ({ value, onChange, placeholder, fontStyle, paperMode = false, contentLanguage, toolbarRight, onSlashTrigger, colorLabels, tableLabels, listLabels }, ref) => {
    const resolvedListLabels = listLabels ?? TRANSLATIONS[contentLanguage ?? 'ko'].composer.list;
    const fontClass = getOfficialDocFontClass(fontStyle);
    const koreanClass = contentLanguage === 'ko' ? ' kcn-korean-official' : '';

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        TextStyle,
        Color,
        BlockIndent,
        EntityLink,
        DocumentListStyle,
        TabSpaces,
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        Table.configure({
          resizable: true,
        }),
        TableRow,
        TableHeader,
        TableCell,
        Placeholder.configure({
          placeholder,
        }),
      ],
      content: value,
      editorProps: {
        attributes: {
          class: paperMode
            ? `tiptap-editor-content tiptap-paper-editor px-1 py-2 ${fontClass}${koreanClass}`
            : `tiptap-editor-content px-5 py-4 ${fontClass}${koreanClass}`,
          'aria-label': 'Official document body editor',
        },
        handleKeyDown: (_view, event) => {
          if (onSlashTrigger && event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            onSlashTrigger();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (ed.isDestroyed || !ed.schema?.cached) return;
        onChange(ed.getHTML());
      },
    });

    // Sync fontStyle class dynamically when user switches typography in composer bar
    useEffect(() => {
      if (!editor || editor.isDestroyed || !editor.schema?.cached) return;
      editor.setOptions({
        editorProps: {
          attributes: {
            class: paperMode
              ? `tiptap-editor-content tiptap-paper-editor px-1 py-2 ${fontClass}${koreanClass}`
              : `tiptap-editor-content px-5 py-4 ${fontClass}${koreanClass}`,
            'aria-label': 'Official document body editor',
          },
        },
      });
    }, [editor, fontClass, koreanClass, paperMode]);

    // Sync external template load into Tiptap without clobbering active cursor typing
    useEffect(() => {
      if (!editor || editor.isDestroyed || !editor.schema?.cached) return;
      if (value !== editor.getHTML()) {
        editor.commands.setContent(value || '<p></p>', { emitUpdate: false });
      }
    }, [value, editor]);

    useImperativeHandle(
      ref,
      () => ({
        insertText(rawText: string) {
          if (!editor || editor.isDestroyed || !editor.schema?.cached) return;
          const { from } = editor.state.selection;
          const charBefore =
            from > 1 ? editor.state.doc.textBetween(from - 1, from, '') : '';
          const needsLeadingSpace = charBefore.length > 0 && !/\s/.test(charBefore);
          const formatted = formatDictationInsertion(rawText, needsLeadingSpace);
          if (!formatted) return;
          editor.chain().focus().insertContent(formatted).run();
        },
        insertHtml(html: string) {
          if (!editor || editor.isDestroyed || !editor.schema?.cached || !html) return;
          editor.chain().focus().insertContent(html).run();
        },
      }),
      [editor]
    );

    if (!editor || editor.isDestroyed || !editor.schema?.cached) return null;

    const btnClass = (active: boolean) =>
      paperMode
        ? `inline-flex items-center justify-center rounded-md w-7 h-7 transition-colors cursor-pointer shrink-0 ${
            active
              ? 'bg-neutral-900 text-white'
              : 'text-neutral-600 hover:bg-neutral-200/80 hover:text-neutral-950'
          }`
        : `inline-flex items-center justify-center rounded-md min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 px-2.5 py-2 text-sm transition-colors cursor-pointer shrink-0 ${
            active
              ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
              : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface)] hover:text-[var(--kcn-text)]'
          }`;

    const dividerClass = paperMode
      ? 'h-3.5 w-px bg-neutral-300 mx-0.5 shrink-0'
      : 'h-4 w-px bg-[var(--kcn-border)] mx-1 shrink-0';

    const getIndentTarget = () => {
      const { $from } = editor.state.selection;
      let fallback: { type: string; indent: number } | null = null;
      for (let depth = $from.depth; depth > 0; depth--) {
        const node = $from.node(depth);
        if (node.type.name === 'listItem') {
          return { type: node.type.name, indent: Number(node.attrs.indent) || 0 };
        }
        if (
          !fallback &&
          (node.type.name === 'paragraph' || node.type.name === 'heading' || node.type.name === 'blockquote')
        ) {
          fallback = { type: node.type.name, indent: Number(node.attrs.indent) || 0 };
        }
      }
      return fallback;
    };

    const changeIndent = (amount: number) => {
      const target = getIndentTarget();
      if (!target) return;
      if (target.type === 'listItem') {
        const chain = editor.chain().focus();
        if (amount > 0) chain.sinkListItem('listItem').run();
        else chain.liftListItem('listItem').run();
        return;
      }
      const indent = Math.min(MAX_INDENT_LEVEL, Math.max(0, target.indent + amount));
      editor.chain().focus().updateAttributes(target.type, { indent }).run();
    };

    return (
      <div
        className={
          paperMode
            ? 'flex-1 flex flex-col rounded-lg border border-transparent hover:border-neutral-200 focus-within:border-neutral-300 transition-colors'
            : 'rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] overflow-hidden'
        }
      >
        {/* Tiptap Formatting Toolbar */}
        <div
          role="toolbar"
          aria-label="Word processor formatting toolbar"
          data-non-printable-chrome="true"
          className={
            paperMode
              ? 'flex flex-nowrap sm:flex-wrap items-center gap-0.5 overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-50/95 px-2 py-1.5 mb-2'
              : 'flex flex-nowrap sm:flex-wrap items-center gap-1 overflow-x-auto border-b border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-2.5 sm:px-3 py-2 sm:py-2.5'
          }
        >
          <button
            type="button"
            title="H1"
            aria-label="Heading 1"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={btnClass(editor.isActive('heading', { level: 1 }))}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="H2"
            aria-label="Heading 2"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={btnClass(editor.isActive('heading', { level: 2 }))}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>

          <span className={dividerClass} aria-hidden="true" />

          <button
            type="button"
            title="Bold"
            aria-label="Bold"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={btnClass(editor.isActive('bold'))}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Italic"
            aria-label="Italic"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={btnClass(editor.isActive('italic'))}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Underline"
            aria-label="Underline"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={btnClass(editor.isActive('underline'))}
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Strikethrough"
            aria-label="Strikethrough"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={btnClass(editor.isActive('strike'))}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <TextColorPicker editor={editor} labels={colorLabels} buttonClassName={btnClass(false)} />

          <span className={dividerClass} aria-hidden="true" />

          <button
            type="button"
            title="Align left"
            aria-label="Align left"
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
            className={btnClass(editor.isActive({ textAlign: 'left' }))}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Align center"
            aria-label="Align center"
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
            className={btnClass(editor.isActive({ textAlign: 'center' }))}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Align right"
            aria-label="Align right"
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
            className={btnClass(editor.isActive({ textAlign: 'right' }))}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Justify"
            aria-label="Justify"
            onClick={() => editor.chain().focus().setTextAlign('justify').run()}
            className={btnClass(editor.isActive({ textAlign: 'justify' }))}
          >
            <AlignJustify className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={resolvedListLabels.decreaseIndent}
            aria-label={resolvedListLabels.decreaseIndent}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => changeIndent(-1)}
            className={btnClass(false)}
          >
            <IndentDecrease className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={resolvedListLabels.increaseIndent}
            aria-label={resolvedListLabels.increaseIndent}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => changeIndent(1)}
            className={btnClass(false)}
          >
            <IndentIncrease className="w-3.5 h-3.5" />
          </button>

          <span className={dividerClass} aria-hidden="true" />

          <BulletListSplitButton
            editor={editor}
            paperMode={paperMode}
            labels={resolvedListLabels}
          />
          <OrderedListSplitButton
            editor={editor}
            contentLanguage={contentLanguage}
            paperMode={paperMode}
            labels={resolvedListLabels}
          />
          <button
            type="button"
            title="Blockquote"
            aria-label="Blockquote"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={btnClass(editor.isActive('blockquote'))}
          >
            <Quote className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Horizontal rule"
            aria-label="Horizontal rule"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            className={btnClass(false)}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <span className={dividerClass} aria-hidden="true" />

          <TableInsertButton editor={editor} label={tableLabels.insert} className={btnClass(false)} />
          <div className="ml-auto flex items-center gap-0.5 shrink-0">
            {toolbarRight}
            <button
              type="button"
              title="Undo"
              aria-label="Undo"
              onClick={() => editor.chain().focus().undo().run()}
              className={btnClass(false)}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Redo"
              aria-label="Redo"
              onClick={() => editor.chain().focus().redo().run()}
              className={btnClass(false)}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <TableControls editor={editor} labels={tableLabels} paperMode={paperMode} />

        {/* Editor Area */}
        <div className={paperMode ? 'flex-1 overflow-x-auto' : 'overflow-x-auto'}>
          <EditorContent editor={editor} />
        </div>
      </div>
    );
  }
);

TiptapWordProcessor.displayName = 'TiptapWordProcessor';
