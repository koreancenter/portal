-- Migration 0022: Staff Attendance & Daily Worklog (No Geo/GPS collection — K-PIPA & UU PDP data minimization)

CREATE TABLE IF NOT EXISTS attendance_records (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  member_name TEXT NOT NULL DEFAULT '',
  group_code TEXT NOT NULL DEFAULT 'HQ',
  work_date TEXT NOT NULL,
  work_mode TEXT NOT NULL DEFAULT 'office' CHECK (work_mode IN ('office', 'remote', 'field')),
  work_location_note TEXT NOT NULL DEFAULT '',
  clock_in_at TEXT,
  clock_out_at TEXT,
  break_minutes INTEGER NOT NULL DEFAULT 60,
  worked_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'working' CHECK (status IN ('working', 'completed', 'leave', 'half_day')),
  daily_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (member_id, work_date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_records_date
  ON attendance_records(work_date DESC, group_code);

CREATE INDEX IF NOT EXISTS idx_attendance_records_member_date
  ON attendance_records(member_id, work_date DESC);

CREATE TABLE IF NOT EXISTS attendance_todos (
  id TEXT PRIMARY KEY,
  record_id TEXT REFERENCES attendance_records(id) ON DELETE SET NULL,
  member_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  title TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attendance_todos_member_date
  ON attendance_todos(member_id, work_date, sort_order);
