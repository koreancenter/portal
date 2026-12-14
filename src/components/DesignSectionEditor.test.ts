import test from 'node:test';
import assert from 'node:assert/strict';
import { isEditorSchemaReady, safeGetEditorHtml } from './DesignSectionEditor';

test('isEditorSchemaReady rejects null, destroyed, or uninitialized-schema editors', () => {
  assert.equal(isEditorSchemaReady(null), false);
  assert.equal(isEditorSchemaReady(undefined), false);
  assert.equal(isEditorSchemaReady({ isDestroyed: true, schema: { cached: {} } }), false);
  assert.equal(isEditorSchemaReady({ isDestroyed: false, schema: null }), false);
  assert.equal(isEditorSchemaReady({ isDestroyed: false, schema: { cached: null } }), false);
  assert.equal(isEditorSchemaReady({ isDestroyed: false, schema: { cached: Object.create(null) } }), true);
});

test('safeGetEditorHtml avoids null schema.cached TypeError on destroyed editors', () => {
  const destroyedEditor = {
    isDestroyed: true,
    schema: null as { cached?: unknown } | null,
    getHTML() {
      // Mirrors ProseMirror DOMSerializer.fromSchema(this.schema) reading schema.cached
      return String((this.schema as { cached: Record<string, unknown> }).cached.domSerializer);
    },
  };

  assert.equal(safeGetEditorHtml(destroyedEditor), null);
  assert.equal(
    safeGetEditorHtml({
      isDestroyed: false,
      schema: null,
      getHTML: () => '<p>should not be called</p>',
    }),
    null
  );
  assert.equal(
    safeGetEditorHtml({
      isDestroyed: false,
      schema: { cached: Object.create(null) },
      getHTML: () => '<p>Header</p>',
    }),
    '<p>Header</p>'
  );
  assert.equal(
    safeGetEditorHtml({
      isDestroyed: false,
      schema: { cached: Object.create(null) },
      getHTML: () => {
        throw new TypeError("Cannot read properties of null (reading 'cached')");
      },
    }),
    null
  );
});
