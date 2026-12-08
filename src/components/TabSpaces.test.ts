import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { TabSpaces } from './TabSpaces';

function createEditor(content: JSONContent): Editor {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, Table, TableRow, TableCell, TableHeader, TabSpaces],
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

function pressTab(editor: Editor, shift = false): boolean {
  const event = {
    key: 'Tab', keyCode: 9, ctrlKey: false, metaKey: false, altKey: false, shiftKey: shift,
  } as KeyboardEvent;
  return editor.state.plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, editor.view, event) === true);
}

test('Tab inserts visible spaces at the caret and replaces selected text', () => {
  const editor = createEditor({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Date: Tuesday', marks: [{ type: 'bold' }] }] }],
  });
  selectText(editor, 'Date: Tuesday', 5, 6);
  assert.equal(pressTab(editor), true);
  assert.equal(editor.state.doc.textContent, `Date:${'\u00a0'.repeat(4)}Tuesday`);
  assert.equal(editor.state.doc.firstChild?.firstChild?.marks[0]?.type.name, 'bold');
  editor.destroy();
});

test('Tab in a paragraph after a list inserts spaces instead of joining the list', () => {
  const editor = createEditor({
    type: 'doc',
    content: [
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Next' }] },
    ],
  });
  selectText(editor, 'Next');
  assert.equal(pressTab(editor), true);
  assert.equal(editor.state.doc.childCount, 2);
  assert.equal(editor.state.doc.lastChild?.textContent, `${'\u00a0'.repeat(4)}Next`);
  editor.destroy();
});

test('Tab and Shift-Tab retain list nesting behavior', () => {
  const editor = createEditor({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: ['First', 'Second'].map((text) => ({
        type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      })),
    }],
  });
  selectText(editor, 'Second');
  assert.equal(pressTab(editor), true);
  assert.equal(editor.state.doc.firstChild?.childCount, 1);
  assert.equal(editor.state.doc.firstChild?.firstChild?.lastChild?.type.name, 'orderedList');
  assert.equal(pressTab(editor, true), true);
  assert.equal(editor.state.doc.firstChild?.childCount, 2);
  editor.destroy();
});

test('Tab navigates table cells without inserting spaces', () => {
  const cell = (text: string): JSONContent => ({
    type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const editor = createEditor({
    type: 'doc',
    content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('A'), cell('B')] }] }],
  });
  selectText(editor, 'A');
  assert.equal(pressTab(editor), true);
  assert.equal(editor.state.selection.$from.parent.textContent, 'B');
  assert.equal(editor.state.doc.textContent, 'AB');
  editor.destroy();
});

test('Tab inserts ordinary spaces in code blocks', () => {
  const editor = createEditor({
    type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }],
  });
  selectText(editor, 'code');
  assert.equal(pressTab(editor), true);
  assert.equal(editor.state.doc.textContent, '    code');
  editor.destroy();
});
