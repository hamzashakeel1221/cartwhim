-- Products shown in the store must be approved first (Approve button in /admin/products).
-- One row per approved product, for admin-added products AND the built-in ones in src/lib/catalog.ts (matched by slug).
-- No row means not approved, so every existing product and every product added later starts hidden from the store
-- and the store is empty until the first product is approved. The admin list always shows every product.
CREATE TABLE IF NOT EXISTS product_approvals (
  slug TEXT PRIMARY KEY,
  approved_at TEXT NOT NULL
);
