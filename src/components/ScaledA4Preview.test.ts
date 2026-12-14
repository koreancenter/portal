import test from 'node:test';
import assert from 'node:assert/strict';
import { A4_LOGICAL_WIDTH_PX, computeA4PreviewLayout } from './ScaledA4Preview';

test('computeA4PreviewLayout scales narrower containers proportionally from fixed A4 width', () => {
  const narrow = computeA4PreviewLayout(560, 1123, A4_LOGICAL_WIDTH_PX);
  assert.equal(narrow.isScaled, true);
  assert.ok(Math.abs(narrow.scale - 560 / 794) < 1e-6);
  assert.equal(narrow.outerWidthPx, 560);
  assert.equal(narrow.outerHeightPx, Math.round(1123 * (560 / 794)));
});

test('computeA4PreviewLayout keeps full A4 scale when container is at least logical A4 width', () => {
  const wide = computeA4PreviewLayout(1000, 1123, A4_LOGICAL_WIDTH_PX);
  assert.equal(wide.isScaled, false);
  assert.equal(wide.scale, 1);
  assert.equal(wide.outerWidthPx, A4_LOGICAL_WIDTH_PX);
  assert.equal(wide.outerHeightPx, null);
});

test('computeA4PreviewLayout handles unmeasured zero dimensions safely', () => {
  const initial = computeA4PreviewLayout(0, 0, A4_LOGICAL_WIDTH_PX);
  assert.equal(initial.isScaled, false);
  assert.equal(initial.scale, 1);
  assert.equal(initial.outerWidthPx, null);
  assert.equal(initial.outerHeightPx, null);
});
