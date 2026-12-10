CREATE TABLE IF NOT EXISTS schedule_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  is_all_day INTEGER NOT NULL DEFAULT 0,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Seoul',
  scope TEXT NOT NULL DEFAULT 'org' CHECK (scope IN ('org', 'group')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_schedule_events_range
  ON schedule_events(start_at, end_at);

CREATE TABLE IF NOT EXISTS schedule_event_groups (
  event_id TEXT NOT NULL REFERENCES schedule_events(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES member_groups(code) ON DELETE CASCADE,
  PRIMARY KEY (event_id, group_id)
);

CREATE INDEX IF NOT EXISTS idx_schedule_event_groups_group
  ON schedule_event_groups(group_id, event_id);

CREATE TABLE IF NOT EXISTS schedule_event_documents (
  event_id TEXT NOT NULL REFERENCES schedule_events(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES official_documents(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_schedule_event_documents_document
  ON schedule_event_documents(document_id, event_id);
