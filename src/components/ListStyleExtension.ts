import { Extension, type Editor } from '@tiptap/core';
import type { Locale } from '../types';
import {
  DEFAULT_BULLET_LIST_STYLE,
  getDefaultOrderedListStyle,
  normalizeBulletListStyle,
  normalizeOrderedListStyle,
  resolveBulletListStyle,
  resolveOrderedListStyle,
  type BulletListStyle,
  type OrderedListStyle,
} from '../utils/documentLists';

export type ListNodeName = 'orderedList' | 'bulletList';

export const DocumentListStyle = Extension.create({
  name: 'documentListStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['orderedList'],
        attributes: {
          listStyle: {
            default: null,
            parseHTML: (element) => normalizeOrderedListStyle(element.getAttribute('data-list-style')),
            renderHTML: (attributes) => {
              const style = normalizeOrderedListStyle(attributes.listStyle);
              return style ? { 'data-list-style': style } : {};
            },
          },
        },
      },
      {
        types: ['bulletList'],
        attributes: {
          listStyle: {
            default: null,
            parseHTML: (element) => normalizeBulletListStyle(element.getAttribute('data-list-style')),
            renderHTML: (attributes) => {
              const style = normalizeBulletListStyle(attributes.listStyle);
              return style ? { 'data-list-style': style } : {};
            },
          },
        },
      },
    ];
  },
});

interface RootListMatch {
  pos: number;
  listStyle: unknown;
}

export function getInnermostListType(editor: Editor): ListNodeName | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name;
    if (name === 'orderedList' || name === 'bulletList') return name;
  }
  return null;
}

/**
 * Finds the outermost contiguous ancestor of the given list type containing
 * the current selection. For example, inside `ol > li > ol`, this returns the
 * outer `ol`; inside `ol > li > ul`, searching for `bulletList` returns the
 * inner `ul` and searching for `orderedList` returns `null`.
 */
export function findOutermostContiguousList(editor: Editor, listType: ListNodeName): RootListMatch | null {
  const { $from } = editor.state.selection;
  const otherListType: ListNodeName = listType === 'orderedList' ? 'bulletList' : 'orderedList';
  let match: RootListMatch | null = null;
  let sawMatchingList = false;

  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === listType) {
      match = { pos: $from.before(depth), listStyle: node.attrs.listStyle };
      sawMatchingList = true;
    } else if (node.type.name === otherListType) {
      if (!sawMatchingList) return null;
      break;
    } else if (node.type.name === 'listItem') {
      continue;
    } else if (sawMatchingList) {
      break;
    }
  }

  return match;
}

export function getActiveOrderedListStyle(editor: Editor, contentLanguage?: Locale): OrderedListStyle {
  const match = findOutermostContiguousList(editor, 'orderedList');
  if (!match) return getDefaultOrderedListStyle(contentLanguage);
  return resolveOrderedListStyle(match.listStyle, contentLanguage);
}

export function getActiveBulletListStyle(editor: Editor): BulletListStyle {
  const match = findOutermostContiguousList(editor, 'bulletList');
  if (!match) return DEFAULT_BULLET_LIST_STYLE;
  return resolveBulletListStyle(match.listStyle);
}

function setRootListStyleAttribute(
  editor: Editor,
  listType: ListNodeName,
  style: OrderedListStyle | BulletListStyle
): boolean {
  const match = findOutermostContiguousList(editor, listType);
  if (!match) return false;

  const { state, view } = editor;
  const rootNode = state.doc.nodeAt(match.pos);
  if (!rootNode || rootNode.type.name !== listType) return false;

  const tr = state.tr.setNodeMarkup(match.pos, undefined, {
    ...rootNode.attrs,
    listStyle: style,
  });

  // Clear conflicting explicit listStyle on nested same-type lists inside this
  // root list so the entire multi-level hierarchy follows the chosen preset.
  const otherListType: ListNodeName = listType === 'orderedList' ? 'bulletList' : 'orderedList';
  const walkChildren = (node: typeof rootNode, startPos: number) => {
    node.forEach((child, offset) => {
      const childPos = startPos + offset;
      if (child.type.name === otherListType) return;
      if (child.type.name === listType) {
        if (child.attrs.listStyle != null) {
          tr.setNodeMarkup(childPos, undefined, { ...child.attrs, listStyle: null });
        }
        walkChildren(child, childPos + 1);
      } else if (child.type.name === 'listItem') {
        walkChildren(child, childPos + 1);
      }
    });
  };
  walkChildren(rootNode, match.pos + 1);

  if (tr.docChanged) {
    view.dispatch(tr);
  }
  return true;
}

export function applyOrderedListStyle(editor: Editor, style: OrderedListStyle): void {
  if (getInnermostListType(editor) !== 'orderedList') {
    editor.chain().focus().toggleOrderedList().run();
  } else {
    editor.commands.focus();
  }
  setRootListStyleAttribute(editor, 'orderedList', style);
}

export function toggleOrderedListWithStyle(editor: Editor, defaultStyle: OrderedListStyle): void {
  const wasActive = getInnermostListType(editor) === 'orderedList';
  editor.chain().focus().toggleOrderedList().run();
  if (!wasActive && getInnermostListType(editor) === 'orderedList') {
    setRootListStyleAttribute(editor, 'orderedList', defaultStyle);
  }
}

export function applyBulletListStyle(editor: Editor, style: BulletListStyle): void {
  if (getInnermostListType(editor) !== 'bulletList') {
    editor.chain().focus().toggleBulletList().run();
  } else {
    editor.commands.focus();
  }
  setRootListStyleAttribute(editor, 'bulletList', style);
}

export function toggleBulletListWithStyle(editor: Editor, defaultStyle: BulletListStyle): void {
  const wasActive = getInnermostListType(editor) === 'bulletList';
  editor.chain().focus().toggleBulletList().run();
  if (!wasActive && getInnermostListType(editor) === 'bulletList') {
    setRootListStyleAttribute(editor, 'bulletList', defaultStyle);
  }
}
