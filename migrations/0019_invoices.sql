-- Migration 0019: Global Standard Invoice Management (Member-targeted, USD/KRW/IDR, Official Header/Footer snapshot)

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  group_code TEXT REFERENCES member_groups(code) ON DELETE SET NULL,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  bill_to_snapshot_json TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'KRW', 'IDR')),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'overdue', 'void')),
  line_items_json TEXT NOT NULL DEFAULT '[]',
  subtotal_amount REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  payment_instructions TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  design_json TEXT NOT NULL,
  paid_at TEXT,
  paid_account_id TEXT REFERENCES finance_accounts(id) ON DELETE SET NULL,
  linked_transaction_id TEXT REFERENCES finance_transactions(id) ON DELETE SET NULL,
  verification_token TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invoices_group_date
  ON invoices(group_code, issue_date DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_member_date
  ON invoices(member_id, issue_date DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_status
  ON invoices(status, due_date);
