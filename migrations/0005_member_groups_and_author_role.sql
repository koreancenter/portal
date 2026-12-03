-- Migration 0005: Allow 'author' role in members table CHECK constraint
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS members_new (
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
  role TEXT NOT NULL CHECK (role IN ('admin', 'approver', 'author', 'member')),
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

INSERT INTO members_new (
  id, login_id, password_hash, full_name, email, phone, organization,
  branch_code, branch_name, title, role, status, jurisdiction,
  consent_pipa, consent_uu_pdp, consent_cross_border,
  consent_recorded_at, retention_until, created_at, updated_at
)
SELECT
  id, login_id, password_hash, full_name, email, phone, organization,
  branch_code, branch_name, title, role, status, jurisdiction,
  consent_pipa, consent_uu_pdp, consent_cross_border,
  consent_recorded_at, retention_until, created_at, updated_at
FROM members;

DROP TABLE members;
ALTER TABLE members_new RENAME TO members;

CREATE INDEX IF NOT EXISTS idx_members_branch ON members(branch_code);
CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);

PRAGMA foreign_keys = ON;
