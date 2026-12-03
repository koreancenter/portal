-- Migration 0008: Revoke active sessions when member credentials or status change
ALTER TABLE members ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0;
