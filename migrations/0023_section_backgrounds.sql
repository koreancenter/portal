-- Add background image settings (image, opacity, fit, full-bleed) to header/footer section presets.
ALTER TABLE design_section_presets ADD COLUMN bg_asset_id TEXT;
ALTER TABLE design_section_presets ADD COLUMN bg_image_url TEXT;
ALTER TABLE design_section_presets ADD COLUMN bg_opacity REAL DEFAULT 1;
ALTER TABLE design_section_presets ADD COLUMN bg_fit TEXT DEFAULT 'cover';
ALTER TABLE design_section_presets ADD COLUMN bg_full_bleed INTEGER NOT NULL DEFAULT 1;
