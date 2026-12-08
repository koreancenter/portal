CREATE TABLE IF NOT EXISTS attachment_ownership (
  r2_key TEXT PRIMARY KEY,
  document_id TEXT REFERENCES official_documents(id) ON DELETE SET NULL,
  uploaded_by TEXT,
  created_at TEXT NOT NULL
);

-- Ambiguous keys remain unowned and therefore inaccessible until reviewed.
INSERT INTO attachment_ownership (r2_key, document_id, uploaded_by, created_at)
SELECT json_extract(attachment.value, '$.key'), MIN(doc.id), NULL, MIN(doc.created_at)
FROM official_documents AS doc,
     json_each(CASE WHEN json_valid(doc.attachments_json) THEN doc.attachments_json ELSE '[]' END) AS attachment
WHERE attachment.type = 'object'
  AND typeof(json_extract(attachment.value, '$.key')) = 'text'
  AND length(json_extract(attachment.value, '$.key')) > 0
GROUP BY json_extract(attachment.value, '$.key')
HAVING COUNT(DISTINCT doc.id) = 1;
