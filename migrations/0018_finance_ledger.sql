-- Migration 0018: Finance Management (Multi-currency USD/KRW/IDR, Bank & Cash accounts, Ledger transactions)

CREATE TABLE IF NOT EXISTS finance_accounts (
  id TEXT PRIMARY KEY,
  group_code TEXT REFERENCES member_groups(code) ON DELETE SET NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('bank', 'cash')),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'KRW', 'IDR')),
  opening_balance REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_finance_accounts_currency
  ON finance_accounts(currency, account_type, group_code);

CREATE TABLE IF NOT EXISTS finance_transactions (
  id TEXT PRIMARY KEY,
  group_code TEXT REFERENCES member_groups(code) ON DELETE SET NULL,
  account_id TEXT NOT NULL REFERENCES finance_accounts(id) ON DELETE RESTRICT,
  transaction_date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  income_amount REAL NOT NULL DEFAULT 0 CHECK (income_amount >= 0),
  expense_amount REAL NOT NULL DEFAULT 0 CHECK (expense_amount >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'KRW', 'IDR')),
  reference_invoice_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_finance_tx_currency_date
  ON finance_transactions(currency, transaction_date, created_at);

CREATE INDEX IF NOT EXISTS idx_finance_tx_account_date
  ON finance_transactions(account_id, transaction_date, created_at);

CREATE INDEX IF NOT EXISTS idx_finance_tx_group_date
  ON finance_transactions(group_code, transaction_date);

-- Seed default organization-wide bank & cash accounts for KRW, USD, and IDR
INSERT OR IGNORE INTO finance_accounts (id, group_code, name, account_type, currency, opening_balance, is_active, created_at, updated_at)
VALUES
  ('acc-org-krw-bank', NULL, 'KRW 기본 통장', 'bank', 'KRW', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('acc-org-krw-cash', NULL, 'KRW 현금 금고', 'cash', 'KRW', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('acc-org-usd-bank', NULL, 'USD Bank Account', 'bank', 'USD', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('acc-org-usd-cash', NULL, 'USD Petty Cash', 'cash', 'USD', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('acc-org-idr-bank', NULL, 'IDR Bank Account', 'bank', 'IDR', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('acc-org-idr-cash', NULL, 'IDR Petty Cash', 'cash', 'IDR', 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
