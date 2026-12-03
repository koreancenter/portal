-- Existing single-language documents and snapshots retain their contents as Korean.
ALTER TABLE official_documents ADD COLUMN default_lang TEXT NOT NULL DEFAULT 'ko';
ALTER TABLE official_documents ADD COLUMN title_ko TEXT;
ALTER TABLE official_documents ADD COLUMN content_ko TEXT;
ALTER TABLE official_documents ADD COLUMN title_en TEXT;
ALTER TABLE official_documents ADD COLUMN content_en TEXT;
ALTER TABLE official_documents ADD COLUMN title_id TEXT;
ALTER TABLE official_documents ADD COLUMN content_id TEXT;
UPDATE official_documents SET title_ko = title, content_ko = body_html;

ALTER TABLE document_versions ADD COLUMN default_lang TEXT NOT NULL DEFAULT 'ko';
ALTER TABLE document_versions ADD COLUMN title_ko TEXT;
ALTER TABLE document_versions ADD COLUMN content_ko TEXT;
ALTER TABLE document_versions ADD COLUMN title_en TEXT;
ALTER TABLE document_versions ADD COLUMN content_en TEXT;
ALTER TABLE document_versions ADD COLUMN title_id TEXT;
ALTER TABLE document_versions ADD COLUMN content_id TEXT;
UPDATE document_versions SET title_ko = title, content_ko = body_html;
