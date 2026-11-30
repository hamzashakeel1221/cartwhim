-- Admin-only "Customization needed" flag on products (ticked in /admin/products/<slug>).
-- The storefront never selects this column, so customers never see it.
ALTER TABLE products ADD COLUMN needs_customization INTEGER NOT NULL DEFAULT 0;

-- The admin filter "Customization needed" reads only the flagged rows through this small partial index,
-- instead of every product.
CREATE INDEX IF NOT EXISTS idx_products_customization ON products (created_at) WHERE needs_customization = 1;
