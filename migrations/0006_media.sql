-- Full-quality media in Cloudflare R2 (binding MEDIA). Old photos stored in D1 (data/thumb) keep working.
-- For R2 rows `data` is an empty blob and the files live at:
--   r2_key        the original file, byte for byte as uploaded or as the supplier sent it
--   r2_key_4k     the 4K version of a photo (set by the upscale step), shown instead of the original once present
--   thumb         stays in D1: a small ~560px copy for product cards
ALTER TABLE product_photos ADD COLUMN kind TEXT NOT NULL DEFAULT 'image'; -- image | video
ALTER TABLE product_photos ADD COLUMN r2_key TEXT;
ALTER TABLE product_photos ADD COLUMN r2_key_4k TEXT;
ALTER TABLE product_photos ADD COLUMN width INTEGER;
ALTER TABLE product_photos ADD COLUMN height INTEGER;
ALTER TABLE product_photos ADD COLUMN bytes INTEGER;
ALTER TABLE product_photos ADD COLUMN source_url TEXT; -- where an imported file came from (HHC), so re-imports skip it
CREATE INDEX idx_product_photos_upscale ON product_photos (kind, r2_key_4k);

-- Progress of the bulk import of passed products, one row per product slug in src/data/passed-products.json.
CREATE TABLE bulk_import (
  source_slug TEXT PRIMARY KEY,
  status TEXT NOT NULL,          -- done | skipped | failed
  product_slug TEXT,
  photos INTEGER NOT NULL DEFAULT 0,
  videos INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  updated_at TEXT NOT NULL
);
