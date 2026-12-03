-- Official Document Design Studio Tables (Header/Footer Presets & Image Assets)
-- Supports multiple named header/footer presets, logos, official seals, stamps, and A4 backgrounds.

CREATE TABLE IF NOT EXISTS design_section_presets (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('header', 'footer')),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  html TEXT NOT NULL,
  logo_asset_id TEXT,
  logo_url TEXT,
  logo_position TEXT DEFAULT 'left',
  logo_height_px INTEGER DEFAULT 48,
  show_divider INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_design_presets_type ON design_section_presets(type);

CREATE TABLE IF NOT EXISTS design_assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('logo', 'seal', 'stamp', 'background')),
  data_url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_design_assets_category ON design_assets(category);
