CREATE TABLE IF NOT EXISTS member_groups (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  visibility_mode TEXT NOT NULL DEFAULT 'own_group'
    CHECK (visibility_mode IN ('all', 'own_group', 'custom'))
);

CREATE TABLE IF NOT EXISTS group_memberships (
  group_code TEXT NOT NULL REFERENCES member_groups(code) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  group_role TEXT NOT NULL CHECK (group_role IN ('group_admin', 'approver', 'author', 'viewer')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (group_code, member_id)
);

CREATE INDEX IF NOT EXISTS idx_group_memberships_member ON group_memberships(member_id);

CREATE TABLE IF NOT EXISTS group_visible_members (
  group_code TEXT NOT NULL REFERENCES member_groups(code) ON DELETE CASCADE,
  target_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  PRIMARY KEY (group_code, target_member_id)
);

-- Preserve the existing configured group list, when present.
INSERT OR IGNORE INTO member_groups (code, name)
SELECT json_extract(item.value, '$.code'), json_extract(item.value, '$.name')
FROM system_config AS config,
     json_each(CASE WHEN json_valid(config.value) THEN config.value ELSE '[]' END) AS item
WHERE config.key = 'member_groups'
  AND item.type = 'object'
  AND typeof(json_extract(item.value, '$.code')) = 'text'
  AND length(json_extract(item.value, '$.code')) > 0
  AND typeof(json_extract(item.value, '$.name')) = 'text'
  AND length(json_extract(item.value, '$.name')) > 0;

-- Match the existing application's default groups when no configured groups exist.
INSERT OR IGNORE INTO member_groups (code, name)
SELECT defaults.code, defaults.name
FROM (
  SELECT 'HQ' AS code, '서울 본부' AS name
  UNION ALL SELECT 'JKT', '자카르타 지부'
  UNION ALL SELECT 'SUB', '수라바야 지부'
  UNION ALL SELECT 'DPS', '발리 지부'
  UNION ALL SELECT 'PUS', '부산 지부'
) AS defaults
WHERE NOT EXISTS (SELECT 1 FROM member_groups);

-- Keep groups represented by members even if the configured list omitted them.
INSERT OR IGNORE INTO member_groups (code, name)
SELECT branch_code, branch_name
FROM members
WHERE branch_code <> '';

INSERT OR IGNORE INTO group_memberships (group_code, member_id, group_role, created_at)
SELECT branch_code, id,
       CASE role
         WHEN 'approver' THEN 'approver'
         WHEN 'author' THEN 'author'
         ELSE 'viewer'
       END,
       created_at
FROM members
WHERE branch_code <> '';
