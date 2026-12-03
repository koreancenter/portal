-- Migration 0003: Document Tags support for Cloudflare D1
ALTER TABLE official_documents ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE document_versions ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE document_templates ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
