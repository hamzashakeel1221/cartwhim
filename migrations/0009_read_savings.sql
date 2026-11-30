-- Fewer D1 rows read (the free tier allows 5,000,000 a day).

-- Finding a supplier product by its code (HHC import) used to read every product.
CREATE INDEX IF NOT EXISTS idx_products_supplier_sku ON products (supplier_sku);

-- The 4K upscale queue: only photos still waiting for a 4K version, in the order the script asks for them.
-- Each page of 20 photos used to read every photo row twice.
CREATE INDEX IF NOT EXISTS idx_photos_upscale_queue ON product_photos (created_at, id)
  WHERE kind = 'image' AND r2_key IS NOT NULL AND r2_key_4k IS NULL;
