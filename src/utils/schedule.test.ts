import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateKeyInTimezone,
  dateTimeLocalToUtc,
  dateTimeLocalValue,
  formatDateKey,
  getMonthGridDates,
  getScheduleQueryBounds,
} from './schedule';

test('calendar utilities generate a complete local month grid and buffered query dates', () => {
  const month = new Date(2026, 6, 15);
  const grid = getMonthGridDates(month);
  assert.equal(grid.length, 42);
  assert.equal(grid[0].getDay(), 0);
  assert.equal(grid.at(-1)?.getDay(), 6);
  assert.deepEqual(getScheduleQueryBounds(month), {
    from: '2026-06-30',
    to: '2026-08-01',
  });
  assert.equal(formatDateKey(new Date(2026, 6, 2)), '2026-07-02');
});

test('timezone helpers convert event wall times to and from UTC', () => {
  const utc = dateTimeLocalToUtc('2026-07-02T09:30', 'Asia/Seoul');
  assert.equal(utc, '2026-07-02T00:30:00.000Z');
  assert.ok(utc);
  assert.equal(dateTimeLocalValue(utc, 'Asia/Seoul'), '2026-07-02T09:30');
  assert.equal(dateKeyInTimezone('2026-07-02T18:00:00.000Z', 'Asia/Jakarta'), '2026-07-03');
  assert.equal(dateTimeLocalToUtc('2026-02-30T09:30', 'Asia/Seoul'), null);
});
