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
