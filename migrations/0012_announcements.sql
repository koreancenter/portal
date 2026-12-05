CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_login_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  audience_scope TEXT NOT NULL CHECK (audience_scope IN ('organization', 'groups')),
  group_codes_json TEXT NOT NULL DEFAULT '[]',
  priority TEXT NOT NULL CHECK (priority IN ('normal', 'important', 'urgent')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  pinned INTEGER NOT NULL DEFAULT 0,
  publish_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_announcements_status_schedule
  ON announcements(status, pinned DESC, publish_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_author
  ON announcements(author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (announcement_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_announcement_reads_member
  ON announcement_reads(member_id, read_at DESC);
