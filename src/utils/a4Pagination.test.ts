import test from 'node:test';
import assert from 'node:assert/strict';
import {
  A4_LOGICAL_HEIGHT_PX,
  computeA4PageMetrics,
  formatPageBreakGuideLabel,
  formatPageCountLabel,
} from './a4Pagination';

test('computeA4PageMetrics returns 1 page with no break guides when printable height fits in 1 A4 page', () => {
  const shortDoc = computeA4PageMetrics(1123, 52, A4_LOGICAL_HEIGHT_PX);
  assert.equal(shortDoc.printableHeightPx, 1071);
  assert.equal(shortDoc.estimatedPages, 1);
  assert.deepEqual(shortDoc.pageBreakOffsetsPx, []);

  // Right at the 1-page boundary even when toolbar pushes total height past 1123px
  const exactOnePage = computeA4PageMetrics(1175, 52, A4_LOGICAL_HEIGHT_PX);
  assert.equal(exactOnePage.printableHeightPx, 1123);
  assert.equal(exactOnePage.estimatedPages, 1);
  assert.deepEqual(exactOnePage.pageBreakOffsetsPx, []);
});

test('computeA4PageMetrics detects multi-page overflow and offsets break guides by non-printable toolbar height', () => {
  const twoPages = computeA4PageMetrics(1300, 52, A4_LOGICAL_HEIGHT_PX);
  assert.equal(twoPages.printableHeightPx, 1248);
  assert.equal(twoPages.estimatedPages, 2);
  assert.deepEqual(twoPages.pageBreakOffsetsPx, [1123 + 52]);

  const threePages = computeA4PageMetrics(2400, 48, A4_LOGICAL_HEIGHT_PX);
  assert.equal(threePages.printableHeightPx, 2352);
  assert.equal(threePages.estimatedPages, 3);
  assert.deepEqual(threePages.pageBreakOffsetsPx, [1123 + 48, 2246 + 48]);
});

test('computeA4PageMetrics handles zero or invalid heights safely', () => {
  assert.deepEqual(computeA4PageMetrics(0, 50), {
    printableHeightPx: 0,
    estimatedPages: 1,
    pageBreakOffsetsPx: [],
  });
  assert.deepEqual(computeA4PageMetrics(Number.NaN, 50), {
    printableHeightPx: 0,
    estimatedPages: 1,
    pageBreakOffsetsPx: [],
  });
});

test('formatPageCountLabel and formatPageBreakGuideLabel interpolate placeholders cleanly', () => {
  assert.equal(formatPageCountLabel('A4 {pages}쪽', 1), 'A4 1쪽');
  assert.equal(formatPageCountLabel('A4 {pages}쪽 (1쪽 초과)', 2), 'A4 2쪽 (1쪽 초과)');
  assert.equal(formatPageBreakGuideLabel('{end}쪽 끝 / {start}쪽 시작', 1, 2), '1쪽 끝 / 2쪽 시작');
});
