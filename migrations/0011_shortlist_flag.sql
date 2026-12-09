-- Admin-only "Shortlisted" flag on products (ticked in /admin/products/<slug>).
-- The storefront never selects this column, so customers never see it.
ALTER TABLE products ADD COLUMN shortlisted INTEGER NOT NULL DEFAULT 0;

-- The admin filter "Shortlist" reads only the shortlisted rows through this small partial index,
-- instead of every product.
CREATE INDEX IF NOT EXISTS idx_products_shortlisted ON products (created_at) WHERE shortlisted = 1;
