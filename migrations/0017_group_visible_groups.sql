-- Migration 0017: Allow 'selected_groups' visibility mode and store visible target groups
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS member_groups_new (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  visibility_mode TEXT NOT NULL DEFAULT 'own_group'
    CHECK (visibility_mode IN ('all', 'own_group', 'custom', 'selected_groups'))
);

INSERT INTO member_groups_new (code, name, visibility_mode)
SELECT code, name, visibility_mode
FROM member_groups;

DROP TABLE member_groups;
ALTER TABLE member_groups_new RENAME TO member_groups;

CREATE TABLE IF NOT EXISTS group_visible_groups (
  group_code TEXT NOT NULL REFERENCES member_groups(code) ON DELETE CASCADE,
  target_group_code TEXT NOT NULL REFERENCES member_groups(code) ON DELETE CASCADE,
  PRIMARY KEY (group_code, target_group_code)
);

PRAGMA foreign_keys = ON;
