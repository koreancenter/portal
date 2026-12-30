import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { Extension, mergeAttributes, Node } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Minus,
  Redo2,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { DesignAsset, DocumentFontStyle } from '../types';
import { isSafeDesignImageUrl } from '../utils/designAssets';
import { getOfficialDocFontClass } from './OfficialDocChrome';

const SECTION_FONT_SIZES = ['9px', '10px', '11px', '12px', '13px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'] as const;
const SECTION_LINE_HEIGHTS = ['1.0', '1.15', '1.25', '1.4', '1.5', '1.75', '2.0'] as const;

const SectionFontSize = Extension.create({
  name: 'sectionFontSize',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el) => {
              const raw = el.style?.fontSize?.trim();
              return raw || null;
            },
            renderHTML: (attrs) => {
              if (!attrs.fontSize) return {};
              return { style: `font-size: ${attrs.fontSize}` };
            },
          },
        },
      },
    ];
  },
});

const SectionLineHeight = Extension.create({
  name: 'sectionLineHeight',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => {
              const raw = el.style?.lineHeight?.trim();
              return raw || null;
            },
            renderHTML: (attrs) => {
              if (!attrs.lineHeight) return {};
              return { style: `line-height: ${attrs.lineHeight}` };
            },
          },
        },
      },
    ];
  },
});

const DesignInlineImage = Node.create({
  name: 'designImage',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('src');
          return isSafeDesignImageUrl(raw) ? raw : null;
        },
      },
      alt: {
        default: '',
      },
      style: {
        default: 'height: 48px; width: auto; display: inline-block;',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const src = typeof HTMLAttributes.src === 'string' ? HTMLAttributes.src : '';
    if (!isSafeDesignImageUrl(src)) {
      return ['span', { class: 'hidden' }];
    }
    return [
      'img',
      mergeAttributes(HTMLAttributes, {
        referrerpolicy: 'no-referrer',
      }),
    ];
  },
});

export interface DesignSectionEditorHandle {
  insertImage: (asset: DesignAsset, heightPx?: number) => void;
}

export function isEditorSchemaReady(
  editor: { isDestroyed?: boolean; schema?: { cached?: unknown } | null } | null | undefined
): boolean {
  return Boolean(editor && !editor.isDestroyed && editor.schema && editor.schema.cached != null);
}

export function safeGetEditorHtml(
  editor:
    | { isDestroyed?: boolean; schema?: { cached?: unknown } | null; getHTML: () => string }
    | null
    | undefined
): string | null {
  if (!isEditorSchemaReady(editor)) return null;
  try {
    return editor!.getHTML();
  } catch {
    return null;
  }
}

interface DesignSectionEditorProps {
  t: TranslationDict;
  value: string;
  onChange: (html: string) => void;
  placeholder: string;
  fontStyle: DocumentFontStyle;
  insertableAssets: DesignAsset[];
  ariaLabel: string;
}

export const DesignSectionEditor = forwardRef<DesignSectionEditorHandle, DesignSectionEditorProps>(
  ({ t, value, onChange, placeholder, fontStyle, insertableAssets, ariaLabel }, ref) => {
    const [showImagePicker, setShowImagePicker] = useState(false);
    const [insertHeightPx, setInsertHeightPx] = useState<40 | 64 | 96>(64);

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        TextStyle,
        SectionFontSize,
        SectionLineHeight,
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        Placeholder.configure({
          placeholder,
        }),
        DesignInlineImage,
      ],
      content: value || '<p></p>',
      editorProps: {
        attributes: {
          class: `tiptap-editor-content tiptap-section-editor px-4 py-3 ${getOfficialDocFontClass(fontStyle)}`,
          'aria-label': ariaLabel,
        },
      },
      onUpdate: ({ editor: ed }) => {
        const html = safeGetEditorHtml(ed);
        if (html !== null) {
          onChange(html);
        }
      },
    });

    useEffect(() => {
      if (!isEditorSchemaReady(editor)) return;
      editor!.setOptions({
        editorProps: {
          attributes: {
            class: `tiptap-editor-content tiptap-section-editor px-4 py-3 ${getOfficialDocFontClass(fontStyle)}`,
            'aria-label': ariaLabel,
          },
        },
      });
    }, [editor, fontStyle, ariaLabel]);

    useEffect(() => {
      const currentHtml = safeGetEditorHtml(editor);
      if (currentHtml === null) return;
      if (value !== currentHtml) {
        editor!.commands.setContent(value || '<p></p>', { emitUpdate: false });
      }
    }, [value, editor]);

    const doInsertImage = (asset: DesignAsset, heightPx: number = insertHeightPx) => {
      if (!isEditorSchemaReady(editor) || !isSafeDesignImageUrl(asset.dataUrl)) return;
      const safeHeight = Math.min(140, Math.max(24, heightPx));
      editor!
        .chain()
        .focus()
        .insertContent({
          type: 'designImage',
          attrs: {
            src: asset.dataUrl,
            alt: asset.name,
            style: `height: ${safeHeight}px; width: auto; display: inline-block;`,
          },
        })
        .run();
      setShowImagePicker(false);
    };

    useImperativeHandle(
      ref,
      () => ({
        insertImage(asset: DesignAsset, heightPx?: number) {
          doInsertImage(asset, heightPx ?? 56);
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [editor, insertHeightPx]
    );

    if (!isEditorSchemaReady(editor)) return null;

    const btnClass = (active: boolean) =>
      `inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors cursor-pointer shrink-0 ${
        active
          ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
          : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface)] hover:text-[var(--kcn-text)]'
      }`;

    return (
      <div className="rounded-xl border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden">
        <div
          role="toolbar"
          aria-label={ariaLabel}
          className="flex flex-wrap items-center gap-0.5 border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-2 py-1.5"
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
          <button
            type="button"
            title="H3"
            aria-label="Heading 3"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={btnClass(editor.isActive('heading', { level: 3 }))}
          >
            <Heading3 className="w-3.5 h-3.5" />
          </button>

          <span className="h-3.5 w-px bg-[var(--kcn-border)] mx-1" aria-hidden="true" />

          {/* Font Size */}
          <select
            aria-label="글자 크기"
            title="글자 크기"
            value={(editor.getAttributes('textStyle').fontSize as string) || ''}
            onChange={(e) => {
              const size = e.target.value;
              if (!size) {
                editor.chain().focus().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run();
              } else {
                editor.chain().focus().setMark('textStyle', { fontSize: size }).run();
              }
            }}
            className="h-7 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-1.5 text-[11px] font-mono text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] cursor-pointer"
          >
            <option value="">크기</option>
            {SECTION_FONT_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>

          {/* Line Height */}
          <select
            aria-label="행간"
            title="행간"
            value={
              (editor.getAttributes('paragraph').lineHeight as string) ||
              (editor.getAttributes('heading').lineHeight as string) ||
              ''
            }
            onChange={(e) => {
              const lh = e.target.value || null;
              const blockType = editor.isActive('heading') ? 'heading' : 'paragraph';
              editor.chain().focus().updateAttributes(blockType, { lineHeight: lh }).run();
            }}
            className="h-7 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-1.5 text-[11px] font-mono text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)] cursor-pointer"
          >
            <option value="">행간</option>
            {SECTION_LINE_HEIGHTS.map((lh) => (
              <option key={lh} value={lh}>
                {lh}
              </option>
            ))}
          </select>

          <span className="h-3.5 w-px bg-[var(--kcn-border)] mx-1" aria-hidden="true" />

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

          <span className="h-3.5 w-px bg-[var(--kcn-border)] mx-1" aria-hidden="true" />

          <button
            type="button"
            title={t.design.posLeft}
            aria-label={t.design.posLeft}
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
            className={btnClass(editor.isActive({ textAlign: 'left' }))}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={t.design.posCenter}
            aria-label={t.design.posCenter}
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
            className={btnClass(editor.isActive({ textAlign: 'center' }))}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={t.design.posRight}
            aria-label={t.design.posRight}
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
            className={btnClass(editor.isActive({ textAlign: 'right' }))}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Divider"
            aria-label="Horizontal rule"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            className={btnClass(false)}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <span className="h-3.5 w-px bg-[var(--kcn-border)] mx-1" aria-hidden="true" />

          <button
            type="button"
            title={t.design.insertImageHint}
            aria-label={t.design.insertImageHint}
            aria-expanded={showImagePicker}
            onClick={() => setShowImagePicker((prev) => !prev)}
            className={btnClass(showImagePicker)}
          >
            <ImagePlus className="w-3.5 h-3.5" />
          </button>

          <div className="ml-auto flex items-center gap-0.5">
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

        {/* Inline Asset Insertion Tray */}
        {showImagePicker && (
          <div className="border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-end gap-1">
              {([40, 64, 96] as const).map((px) => (
                <button
                  key={px}
                  type="button"
                  title={`${px}px`}
                  onClick={() => setInsertHeightPx(px)}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                    insertHeightPx === px
                      ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                      : 'border-[var(--kcn-border)] bg-[var(--kcn-surface)] text-[var(--kcn-text-muted)]'
                  }`}
                >
                  {px === 40 ? 'S' : px === 64 ? 'M' : 'L'}
                </button>
              ))}
            </div>

            {insertableAssets.length === 0 ? (
              <p className="text-xs text-[var(--kcn-text-muted)] py-1 text-center">
                {t.common.empty}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {insertableAssets.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    title={asset.name}
                    onClick={() => doInsertImage(asset, insertHeightPx)}
                    className="flex items-center gap-2 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1.5 text-left hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded border border-[var(--kcn-border)] bg-white flex items-center justify-center shrink-0 p-1">
                      <img
                        src={asset.dataUrl}
                        alt={asset.name}
                        referrerPolicy="no-referrer"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <span className="text-xs font-medium text-[var(--kcn-text)] truncate">
                      {asset.name}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto bg-[var(--kcn-surface)]">
          <EditorContent editor={editor} />
        </div>
      </div>
    );
  }
);

DesignSectionEditor.displayName = 'DesignSectionEditor';
