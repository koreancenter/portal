import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceWorkMode,
} from '../types';

export function isAttendanceWorkMode(value: unknown): value is AttendanceWorkMode {
  return value === 'office' || value === 'remote' || value === 'field';
}

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return value === 'working' || value === 'completed' || value === 'leave' || value === 'half_day';
}

/**
 * Computes net worked minutes between clock-in and clock-out, subtracting breakMinutes.
 */
export function computeWorkedMinutes(
  clockInIso: string | null | undefined,
  clockOutIso: string | null | undefined,
  breakMinutes = 0
): number {
  if (!clockInIso || !clockOutIso) return 0;
  const start = new Date(clockInIso).getTime();
  const end = new Date(clockOutIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const rawMinutes = Math.round((end - start) / 60_000);
  const safeBreak = Number.isFinite(breakMinutes) && breakMinutes > 0 ? Math.round(breakMinutes) : 0;
  return Math.max(0, rawMinutes - safeBreak);
}

/**
 * Formats minutes as "Xh Ym" (e.g., 510 -> "8h 30m").
 */
export function formatWorkedDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Summarizes monthly attendance records (days worked, remote days, total hours).
 */
export function summarizeAttendanceMonth(records: AttendanceRecord[]): {
  totalDays: number;
  remoteDays: number;
  fieldDays: number;
  officeDays: number;
  totalMinutes: number;
} {
  let remoteDays = 0;
  let fieldDays = 0;
  let officeDays = 0;
  let totalMinutes = 0;

  for (const r of records) {
    if (r.status === 'leave') continue;
    if (r.workMode === 'remote') remoteDays += 1;
    else if (r.workMode === 'field') fieldDays += 1;
    else officeDays += 1;
    totalMinutes += Math.max(0, r.workedMinutes || 0);
  }

  return {
    totalDays: officeDays + remoteDays + fieldDays,
    remoteDays,
    fieldDays,
    officeDays,
    totalMinutes,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAttendanceCsv(records: AttendanceRecord[]): string {
  const headers = [
    'Date',
    'Member',
    'Group',
    'WorkMode',
    'LocationNote',
    'Status',
    'ClockIn',
    'ClockOut',
    'BreakMin',
    'WorkedMin',
    'DailySummary',
  ];
  const lines = [
    headers.join(','),
    ...records.map((r) =>
      [
        r.workDate,
        r.memberName,
        r.groupCode,
        r.workMode,
        r.workLocationNote,
        r.status,
        r.clockInAt || '',
        r.clockOutAt || '',
        r.breakMinutes,
        r.workedMinutes,
        r.dailySummary,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
