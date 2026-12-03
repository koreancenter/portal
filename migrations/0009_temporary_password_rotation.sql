-- Migration 0009: Require a password change after account creation or administrator reset
ALTER TABLE members ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
