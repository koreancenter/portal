import test from 'node:test';
import assert from 'node:assert/strict';
import { koreanOfficialListMarker } from './koreanOfficialLists';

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
