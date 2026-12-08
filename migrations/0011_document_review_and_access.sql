ALTER TABLE official_documents
  ADD COLUMN access_member_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE official_documents
  ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'inherit' CHECK (access_mode IN ('inherit', 'restricted'));

CREATE TABLE IF NOT EXISTS document_review_items (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES official_documents(id) ON DELETE CASCADE,
  parent_item_id TEXT REFERENCES document_review_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('comment', 'suggestion', 'task', 'reply')),
  body TEXT NOT NULL,
  anchor_text TEXT NOT NULL DEFAULT '',
  assigned_to TEXT REFERENCES members(id),
  due_at TEXT,
  mentioned_member_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'accepted', 'rejected')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_items_document ON document_review_items(document_id, created_at);
CREATE INDEX IF NOT EXISTS idx_review_items_assignee ON document_review_items(assigned_to, status);

CREATE TABLE IF NOT EXISTS user_notifications (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES official_documents(id) ON DELETE CASCADE,
  review_item_id TEXT REFERENCES document_review_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('review_assigned', 'mentioned', 'review_reply', 'approval_requested', 'approval_updated', 'access_granted')),
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON user_notifications(recipient_id, read_at, created_at DESC);
