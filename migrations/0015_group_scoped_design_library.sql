ALTER TABLE design_section_presets ADD COLUMN group_code TEXT REFERENCES member_groups(code) ON DELETE CASCADE;
ALTER TABLE design_assets ADD COLUMN group_code TEXT REFERENCES member_groups(code) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_design_presets_group_type
  ON design_section_presets(group_code, type, updated_at);
CREATE INDEX IF NOT EXISTS idx_design_assets_group_category
  ON design_assets(group_code, category, created_at);

CREATE TABLE IF NOT EXISTS group_design_defaults (
  group_code TEXT PRIMARY KEY REFERENCES member_groups(code) ON DELETE CASCADE,
  design_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
