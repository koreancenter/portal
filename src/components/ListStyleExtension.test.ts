import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  DEFAULT_BULLET_LIST_STYLE,
  getDefaultOrderedListStyle,
  normalizeBulletListStyle,
  normalizeOrderedListStyle,
  resolveBulletListStyle,
  resolveOrderedListStyle,
} from '../utils/documentLists';
import {
  DocumentListStyle,
  applyBulletListStyle,
  applyOrderedListStyle,
  getActiveBulletListStyle,
  getActiveOrderedListStyle,
  toggleBulletListWithStyle,
  toggleOrderedListWithStyle,
} from './ListStyleExtension';
import { TabSpaces } from './TabSpaces';

function createEditor(content: JSONContent): Editor {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, DocumentListStyle, TabSpaces],
    content,
  });
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  return editor;
}

function selectText(editor: Editor, text: string, start = 0, end = start): void {
  let position = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === text) position = pos;
  });
  assert.notEqual(position, -1);
  editor.commands.setTextSelection({ from: position + start, to: position + end });
}

function renderNodeDomSpec(editor: Editor, node: NonNullable<Editor['state']['doc']['firstChild']>) {
  const toDOM = editor.schema.nodes[node.type.name].spec.toDOM;
  assert.ok(toDOM, `Expected toDOM on ${node.type.name}`);
  return toDOM(node) as [string, Record<string, unknown>, ...unknown[]];
}

test('language-aware default and fallback resolution for ordered and bullet lists', () => {
  assert.equal(getDefaultOrderedListStyle('ko'), 'ko-official');
  assert.equal(getDefaultOrderedListStyle('id'), 'id-official');
  assert.equal(getDefaultOrderedListStyle('en'), 'id-official');
  assert.equal(getDefaultOrderedListStyle(undefined), 'ko-official');

  assert.equal(resolveOrderedListStyle(null, 'ko'), 'ko-official');
  assert.equal(resolveOrderedListStyle(null, 'id'), 'id-official');
  assert.equal(resolveOrderedListStyle(null, 'en'), 'id-official');
  assert.equal(resolveOrderedListStyle('roman-alpha', 'ko'), 'roman-alpha');
  assert.equal(resolveOrderedListStyle('unknown', 'en'), 'id-official');

  assert.equal(resolveBulletListStyle(null), DEFAULT_BULLET_LIST_STYLE);
  assert.equal(resolveBulletListStyle('dash-arrow'), 'dash-arrow');
  assert.equal(resolveBulletListStyle('invalid'), 'disc-circle-square');

  assert.equal(normalizeOrderedListStyle('decimal-outline'), 'decimal-outline');
  assert.equal(normalizeOrderedListStyle('disc-circle-square'), null);
  assert.equal(normalizeBulletListStyle('square-circle-dash'), 'square-circle-dash');
  assert.equal(normalizeBulletListStyle('ko-official'), null);
});

test('ordered and bullet listStyle attributes serialize to data-list-style and parse safely', () => {
  const editor = createEditor({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        attrs: { listStyle: 'roman-alpha' },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }] }],
      },
      {
        type: 'bulletList',
        attrs: { listStyle: 'dash-arrow' },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Note' }] }] }],
      },
    ],
  });

  const olNode = editor.state.doc.child(0);
  const ulNode = editor.state.doc.child(1);
  const [olTag, olAttrs] = renderNodeDomSpec(editor, olNode);
  const [ulTag, ulAttrs] = renderNodeDomSpec(editor, ulNode);

  assert.equal(olTag, 'ol');
  assert.equal(olAttrs['data-list-style'], 'roman-alpha');
  assert.equal(ulTag, 'ul');
  assert.equal(ulAttrs['data-list-style'], 'dash-arrow');

  // Verify parseDOM rules parse valid data-list-style and reject invalid values
  const olParseRule = editor.schema.nodes.orderedList.spec.parseDOM?.[0];
  const ulParseRule = editor.schema.nodes.bulletList.spec.parseDOM?.[0];
  assert.ok(olParseRule?.getAttrs);
  assert.ok(ulParseRule?.getAttrs);

  const mockEl = (value: string | null) => ({
    hasAttribute: (name: string) => name === 'data-list-style' && value !== null,
    getAttribute: (name: string) => (name === 'data-list-style' ? value : null),
    querySelector: () => null,
  }) as unknown as HTMLElement;
  assert.equal((olParseRule.getAttrs(mockEl('decimal-outline')) as Record<string, unknown>).listStyle, 'decimal-outline');
  assert.equal((olParseRule.getAttrs(mockEl('dash-arrow')) as Record<string, unknown>).listStyle ?? null, null);
  assert.equal((olParseRule.getAttrs(mockEl(null)) as Record<string, unknown>).listStyle ?? null, null);

  assert.equal((ulParseRule.getAttrs(mockEl('square-circle-dash')) as Record<string, unknown>).listStyle, 'square-circle-dash');
  assert.equal((ulParseRule.getAttrs(mockEl('ko-official')) as Record<string, unknown>).listStyle ?? null, null);
  assert.equal((ulParseRule.getAttrs(mockEl(null)) as Record<string, unknown>).listStyle ?? null, null);

  editor.destroy();
});

test('legacy lists without listStyle omit data-list-style and fall back by language', () => {
  const editor = createEditor({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Legacy' }] }] }],
      },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bullet' }] }] }],
      },
    ],
  });

  const [, olAttrs] = renderNodeDomSpec(editor, editor.state.doc.child(0));
  const [, ulAttrs] = renderNodeDomSpec(editor, editor.state.doc.child(1));
  assert.equal(olAttrs['data-list-style'], undefined);
  assert.equal(ulAttrs['data-list-style'], undefined);

  selectText(editor, 'Legacy');
  assert.equal(getActiveOrderedListStyle(editor, 'ko'), 'ko-official');
  assert.equal(getActiveOrderedListStyle(editor, 'id'), 'id-official');
  assert.equal(getActiveOrderedListStyle(editor, 'en'), 'id-official');

  selectText(editor, 'Bullet');
  assert.equal(getActiveBulletListStyle(editor), 'disc-circle-square');
  editor.destroy();
});

test('toggling a new ordered list applies the language-aware default preset', () => {
  const editor = createEditor({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }],
  });

  selectText(editor, 'Item');
  toggleOrderedListWithStyle(editor, getDefaultOrderedListStyle('id'));
  assert.equal(editor.state.doc.firstChild?.type.name, 'orderedList');
  assert.equal(editor.state.doc.firstChild?.attrs.listStyle, 'id-official');

  // Toggling again removes the ordered list
  toggleOrderedListWithStyle(editor, getDefaultOrderedListStyle('id'));
  assert.equal(editor.state.doc.firstChild?.type.name, 'paragraph');

  // Toggling with Korean default sets ko-official
  toggleOrderedListWithStyle(editor, getDefaultOrderedListStyle('ko'));
  assert.equal(editor.state.doc.firstChild?.type.name, 'orderedList');
  assert.equal(editor.state.doc.firstChild?.attrs.listStyle, 'ko-official');
  editor.destroy();
});

test('changing preset from a nested list item updates the root list of that type', () => {
  const editor = createEditor({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        attrs: { listStyle: 'ko-official' },
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] },
              {
                type: 'orderedList',
                attrs: { listStyle: 'id-official' },
                content: [
                  { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Child' }] }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  selectText(editor, 'Child');
  applyOrderedListStyle(editor, 'decimal-outline');

  const rootList = editor.state.doc.firstChild;
  const nestedList = rootList?.firstChild?.lastChild;
  assert.equal(rootList?.attrs.listStyle, 'decimal-outline');
  assert.equal(nestedList?.attrs.listStyle, null);
  assert.equal(getActiveOrderedListStyle(editor, 'ko'), 'decimal-outline');
  editor.destroy();
});

test('nested bullet list inside ordered list keeps independent preset and supports toggle', () => {
  const editor = createEditor({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        attrs: { listStyle: 'roman-alpha' },
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Outer' }] },
              {
                type: 'bulletList',
                attrs: { listStyle: 'disc-circle-square' },
                content: [
                  { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'InnerBullet' }] }] },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  selectText(editor, 'InnerBullet');
  applyBulletListStyle(editor, 'square-circle-dash');

  const rootOrdered = editor.state.doc.firstChild;
  const innerBullet = rootOrdered?.firstChild?.lastChild;
  assert.equal(rootOrdered?.attrs.listStyle, 'roman-alpha');
  assert.equal(innerBullet?.type.name, 'bulletList');
  assert.equal(innerBullet?.attrs.listStyle, 'square-circle-dash');
  assert.equal(getActiveBulletListStyle(editor), 'square-circle-dash');

  toggleBulletListWithStyle(editor, 'square-circle-dash');
  assert.notEqual(editor.state.doc.firstChild?.firstChild?.lastChild?.type.name, 'bulletList');
  editor.destroy();
});
