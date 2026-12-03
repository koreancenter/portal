-- Migration 0004: Allow 'archived' status in official_documents CHECK constraint
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS official_documents_new (
  id TEXT PRIMARY KEY,
  doc_number TEXT NOT NULL UNIQUE,
  branch_code TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_org TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_org TEXT NOT NULL,
  recipient_email TEXT NOT NULL DEFAULT '',
  recipient_member_ids_json TEXT NOT NULL DEFAULT '[]',
  cc_line TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL,
  security_level TEXT NOT NULL CHECK (security_level IN ('public', 'internal', 'confidential', 'restricted')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'sent', 'received', 'archived')),
  design_json TEXT NOT NULL,
  approval_steps_json TEXT NOT NULL DEFAULT '[]',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  dispatches_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  issued_at TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]'
);

INSERT INTO official_documents_new (
  id, doc_number, branch_code, direction, category, title,
  sender_name, sender_org, recipient_name, recipient_org, recipient_email,
  recipient_member_ids_json, cc_line, body_html, security_level, status,
  design_json, approval_steps_json, attachments_json, dispatches_json,
  created_by, created_at, updated_at, issued_at, tags_json
)
SELECT
  id, doc_number, branch_code, direction, category, title,
  sender_name, sender_org, recipient_name, recipient_org, recipient_email,
  recipient_member_ids_json, cc_line, body_html, security_level, status,
  design_json, approval_steps_json, attachments_json, dispatches_json,
  created_by, created_at, updated_at, issued_at, tags_json
FROM official_documents;

DROP TABLE official_documents;
ALTER TABLE official_documents_new RENAME TO official_documents;

CREATE INDEX IF NOT EXISTS idx_docs_branch_status ON official_documents(branch_code, status);
CREATE INDEX IF NOT EXISTS idx_docs_direction ON official_documents(direction);

PRAGMA foreign_keys = ON;
