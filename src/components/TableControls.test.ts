import test from 'node:test';
import assert from 'node:assert/strict';
import { getTableBubblePosition } from './TableControls';

test('table bubble stays by the visible selection and within the viewport', () => {
  const menu = { width: 200, height: 40 };
  const viewport = { width: 320, height: 200 };
  assert.deepEqual(getTableBubblePosition({ left: 250, right: 350, top: 100, bottom: 130 }, menu, viewport), { left: 112, top: 56 });
  assert.deepEqual(getTableBubblePosition({ left: 0, right: 80, top: 10, bottom: 35 }, menu, viewport), { left: 8, top: 39 });
  assert.equal(getTableBubblePosition({ left: 10, right: 80, top: 60, bottom: 40 }, menu, viewport), null);
});
