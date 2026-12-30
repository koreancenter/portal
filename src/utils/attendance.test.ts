import assert from 'node:assert/strict';
import test from 'node:test';
import type { AttendanceRecord } from '../types';
import {
  computeWorkedMinutes,
  exportAttendanceCsv,
  formatWorkedDuration,
  summarizeAttendanceMonth,
} from './attendance';

test('computeWorkedMinutes subtracts breakMinutes and clamps at zero', () => {
  assert.equal(
    computeWorkedMinutes('2026-12-30T00:00:00.000Z', '2026-12-30T09:00:00.000Z', 60),
    480
  );
  assert.equal(
    computeWorkedMinutes('2026-12-30T09:00:00.000Z', '2026-12-30T09:30:00.000Z', 60),
    0
  );
  assert.equal(computeWorkedMinutes(null, '2026-12-30T09:00:00.000Z', 0), 0);
});

test('formatWorkedDuration formats hours and minutes cleanly', () => {
  assert.equal(formatWorkedDuration(0), '0m');
  assert.equal(formatWorkedDuration(45), '45m');
  assert.equal(formatWorkedDuration(480), '8h');
  assert.equal(formatWorkedDuration(515), '8h 35m');
});

test('summarizeAttendanceMonth aggregates modes and excludes leave days', () => {
  const base = {
    memberId: 'm1',
    memberName: '홍길동',
    groupCode: 'HQ',
    workLocationNote: '',
    clockInAt: '2026-12-01T00:00:00.000Z',
    clockOutAt: '2026-12-01T09:00:00.000Z',
    breakMinutes: 60,
    dailySummary: '',
    createdAt: '',
    updatedAt: '',
  };
  const records: AttendanceRecord[] = [
    { ...base, id: '1', workDate: '2026-12-01', workMode: 'office', status: 'completed', workedMinutes: 480 },
    { ...base, id: '2', workDate: '2026-12-02', workMode: 'remote', status: 'completed', workedMinutes: 450 },
    { ...base, id: '3', workDate: '2026-12-03', workMode: 'field', status: 'working', workedMinutes: 0 },
    { ...base, id: '4', workDate: '2026-12-04', workMode: 'office', status: 'leave', workedMinutes: 0 },
  ];
  const summary = summarizeAttendanceMonth(records);
  assert.equal(summary.totalDays, 3);
  assert.equal(summary.officeDays, 1);
  assert.equal(summary.remoteDays, 1);
  assert.equal(summary.fieldDays, 1);
  assert.equal(summary.totalMinutes, 930);

  const csv = exportAttendanceCsv(records);
  assert.ok(csv.startsWith('\uFEFFDate,Member,Group,WorkMode'));
  assert.ok(csv.includes('홍길동'));
});
