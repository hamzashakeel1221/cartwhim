-- Test data for the end-to-end tests. Loaded into a throwaway local D1 database (.wrangler/e2e), never the live one.
-- A product with sizes and colours, so the tests can pick an option. Supplier "oshi" so nothing is ever sent to HHC.
INSERT INTO products (slug, name, category, supplier, supplier_sku, cost, price, compare_at, stock, description, highlights, tags, scroll3d, published, created_at, updated_at)
VALUES ('e2e-test-tee', 'E2E Test Cotton Tee', 'fashion', 'oshi', 'E2E-TEE', 400, 999, 1499, 15,
        'A plain cotton t-shirt that only exists in the test database.', '["Soft cotton","Two colours"]', '["new"]', 0, 1,
        '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

INSERT INTO product_variants (product_slug, id, position, name, size, color, supplier_sku, cost, price, compare_at, stock, active, updated_at) VALUES
  ('e2e-test-tee', 'v1', 0, 'Black / M', 'M', 'Black', 'E2E-TEE-BM', 400, 999, 1499, 5, 1, '2026-01-01T00:00:00.000Z'),
  ('e2e-test-tee', 'v2', 1, 'Black / L', 'L', 'Black', 'E2E-TEE-BL', 400, 1099, 1499, 5, 1, '2026-01-01T00:00:00.000Z'),
  ('e2e-test-tee', 'v3', 2, 'White / M', 'M', 'White', 'E2E-TEE-WM', 400, 999, 1499, 5, 1, '2026-01-01T00:00:00.000Z'),
  ('e2e-test-tee', 'v4', 3, 'White / L', 'L', 'White', 'E2E-TEE-WL', 400, 1099, 1499, 0, 1, '2026-01-01T00:00:00.000Z');

-- Products must be approved before the store shows them (migration 0012). The shopping tests need products,
-- so the test database approves every built-in product and the test tee.
INSERT INTO product_approvals (slug, approved_at) VALUES
  ('tummy-trimmer-single-spring', '2026-01-01T00:00:00.000Z'),
  ('kids-lcd-writing-tablet-8-5', '2026-01-01T00:00:00.000Z'),
  ('sank-magic-practice-books-4', '2026-01-01T00:00:00.000Z'),
  ('magic-water-drawing-book', '2026-01-01T00:00:00.000Z'),
  ('montessori-busy-book', '2026-01-01T00:00:00.000Z'),
  ('kids-projection-flashlight', '2026-01-01T00:00:00.000Z'),
  ('waterproof-bike-cover', '2026-01-01T00:00:00.000Z'),
  ('digital-kitchen-scale-10kg', '2026-01-01T00:00:00.000Z'),
  ('digital-luggage-scale-50kg', '2026-01-01T00:00:00.000Z'),
  ('bathroom-corner-storage-rack', '2026-01-01T00:00:00.000Z'),
  ('crystal-aroma-gel-air-freshener', '2026-01-01T00:00:00.000Z'),
  ('knee-warmers-pair', '2026-01-01T00:00:00.000Z'),
  ('t9-hair-trimmer', '2026-01-01T00:00:00.000Z'),
  ('c-shape-side-table', '2026-01-01T00:00:00.000Z'),
  ('half-face-bike-mask', '2026-01-01T00:00:00.000Z'),
  ('folding-pedal-exerciser', '2026-01-01T00:00:00.000Z'),
  ('ac-cover-1-5-ton', '2026-01-01T00:00:00.000Z'),
  ('tulip-stainless-steel-bracelet', '2026-01-01T00:00:00.000Z'),
  ('24-cell-drawer-organizer', '2026-01-01T00:00:00.000Z'),
  ('e2e-test-tee', '2026-01-01T00:00:00.000Z');
