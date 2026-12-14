import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bulletListMarker,
  koreanOfficialListMarker,
  orderedListMarker,
} from './koreanOfficialLists';

test('Korean official list markers follow the hierarchy and continue past the alphabet', () => {
  assert.deepEqual(
    Array.from({ length: 9 }, (_, index) => koreanOfficialListMarker(index + 1, 1)),
    ['1.', '가.', '1)', '가)', '(1)', '(가)', '①', '㉮', '1.']
  );
  assert.equal(koreanOfficialListMarker(2, 14), '하.');
  assert.equal(koreanOfficialListMarker(2, 15), '가가.');
  assert.equal(koreanOfficialListMarker(4, 16), '가나)');
  assert.equal(koreanOfficialListMarker(7, 0), '⓪');
  assert.equal(koreanOfficialListMarker(7, 21), '21.');
  assert.equal(koreanOfficialListMarker(8, 15), '15.');
  assert.equal(koreanOfficialListMarker(2, -1), '-1.');
});

test('Indonesian official, Roman outline, decimal outline, and bullet presets format each level', () => {
  assert.deepEqual(
    Array.from({ length: 6 }, (_, index) => orderedListMarker('id-official', index + 1, 1)),
    ['1.', 'a.', '1)', 'a)', '(1)', '(a)']
  );
  assert.deepEqual(
    Array.from({ length: 6 }, (_, index) => orderedListMarker('roman-alpha', index + 1, 1)),
    ['I.', 'A.', '1.', 'a.', '1)', '(a)']
  );
  assert.equal(orderedListMarker('roman-alpha', 1, 4), 'IV.');
  assert.equal(orderedListMarker('decimal-outline', 1, 2, []), '2.');
  assert.equal(orderedListMarker('decimal-outline', 2, 3, [2]), '2.3.');
  assert.equal(orderedListMarker('decimal-outline', 3, 1, [2, 3]), '2.3.1.');

  assert.deepEqual(
    [1, 2, 3, 4].map((level) => bulletListMarker('disc-circle-square', level)),
    ['•', '◦', '▪', '–']
  );
  assert.deepEqual(
    [1, 2, 3, 4].map((level) => bulletListMarker('square-circle-dash', level)),
    ['▪', '◦', '–', '·']
  );
  assert.deepEqual(
    [1, 2, 3].map((level) => bulletListMarker('dash-arrow', level)),
    ['–', '▸', '·']
  );
});
