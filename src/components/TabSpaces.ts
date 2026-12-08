import { Extension } from '@tiptap/core';

export const TabSpaces = Extension.create({
  name: 'tabSpaces',
  priority: 200,
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('table') || this.editor.isActive('listItem')) return false;
        const spaces = this.editor.isActive('codeBlock') ? '    ' : '\u00a0\u00a0\u00a0\u00a0';
        return this.editor.commands.insertContent({ type: 'text', text: spaces });
      },
    };
  },
});
