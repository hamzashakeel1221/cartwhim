-- Product options (size, colour...) that the customer picks on the product page.
-- One row per HHC variation. A product with rows here must be ordered with one of them; its own price is the
-- lowest option price ("from") and its stock is the sum of the options' stock.
CREATE TABLE product_variants (
  product_slug TEXT NOT NULL,
  id TEXT NOT NULL,                   -- stable within the product, e.g. "v123" for HHC variation 123
  position INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,                 -- the supplier's option name, e.g. "Black / XL"
  size TEXT,                          -- read from the name, when it has a size
  color TEXT,                         -- read from the name, when it has a colour
  supplier_sku TEXT,                  -- "<hhcProductId>-v<variationId>", sent to HHC with the order
  cost INTEGER,
  price INTEGER NOT NULL,
  compare_at INTEGER,
  stock INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,                     -- the supplier's photo of this option
  active INTEGER NOT NULL DEFAULT 1,  -- 0 when the supplier disabled the option
  updated_at TEXT NOT NULL,
  PRIMARY KEY (product_slug, id)
);
CREATE INDEX idx_product_variants_sku ON product_variants (supplier_sku);

-- order_items used (order_id, slug) as its key, so one order could not hold two sizes of the same product.
-- Rebuilt with the chosen option in the key. Old rows get variant_id ''.
CREATE TABLE order_items_v2 (
  order_id TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  variant_name TEXT,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  supplier TEXT NOT NULL,
  supplier_sku TEXT,
  cost INTEGER,
  PRIMARY KEY (order_id, slug, variant_id)
);
INSERT INTO order_items_v2 (order_id, slug, variant_id, name, price, qty, supplier, supplier_sku, cost)
  SELECT order_id, slug, '', name, price, qty, supplier, supplier_sku, cost FROM order_items;
DROP TABLE order_items;
ALTER TABLE order_items_v2 RENAME TO order_items;
CREATE INDEX idx_order_items_supplier ON order_items (supplier);

-- Progress of loading the options of products imported before this migration (admin → HHC → Sizes and colours).
CREATE TABLE variant_backfill (
  product_slug TEXT PRIMARY KEY,
  status TEXT NOT NULL,               -- done | single | failed
  options INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  updated_at TEXT NOT NULL
);
