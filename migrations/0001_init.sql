-- Cloudflare D1 (SQLite) Schema for KCN Membership Portal (portal.koreancenter.net)
-- Compliant with Korea PIPA & Indonesia UU PDP No. 27/2022

CREATE TABLE IF NOT EXISTS system_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  login_id TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL,
  branch_code TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'approver', 'member')),
  status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'anonymized')),
  jurisdiction TEXT NOT NULL CHECK (jurisdiction IN ('KR', 'ID', 'GLOBAL')),
  consent_pipa INTEGER NOT NULL DEFAULT 0,
  consent_uu_pdp INTEGER NOT NULL DEFAULT 0,
  consent_cross_border INTEGER NOT NULL DEFAULT 0,
  consent_recorded_at TEXT NOT NULL,
  retention_until TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_members_branch ON members(branch_code);
CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);

CREATE TABLE IF NOT EXISTS official_documents (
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
  status TEXT NOT NULL CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'sent', 'received')),
  design_json TEXT NOT NULL,
  approval_steps_json TEXT NOT NULL DEFAULT '[]',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  dispatches_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  issued_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_docs_branch_status ON official_documents(branch_code, status);
CREATE INDEX IF NOT EXISTS idx_docs_direction ON official_documents(direction);

CREATE TABLE IF NOT EXISTS document_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_title TEXT NOT NULL,
  body_html TEXT NOT NULL,
  design_json TEXT NOT NULL,
  security_level TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS share_links (
  token TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES official_documents(id) ON DELETE CASCADE,
  passcode_hash TEXT,
  disable_download INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  views_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS privacy_audit_logs (
  id TEXT PRIMARY KEY,
  actor_login_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON privacy_audit_logs(timestamp DESC);
