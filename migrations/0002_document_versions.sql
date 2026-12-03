-- Migration 0002: Official Document Version History for Cloudflare D1
CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES official_documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  doc_number TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_org TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_org TEXT NOT NULL,
  recipient_email TEXT NOT NULL DEFAULT '',
  cc_line TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL,
  security_level TEXT NOT NULL,
  status TEXT NOT NULL,
  design_json TEXT NOT NULL,
  saved_by TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_doc_versions_doc ON document_versions(document_id, version_number DESC);
