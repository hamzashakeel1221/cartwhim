-- Product reviews. Only customers with a delivered order for the product can write one, and each review is
-- hidden until the owner approves it in /admin/reviews. One review per customer per product.
CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  product_slug TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  order_id TEXT NOT NULL,
  name TEXT NOT NULL,            -- shown as e.g. "Ali K." on the product page
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  created_at TEXT NOT NULL,
  UNIQUE (product_slug, customer_id)
);
CREATE INDEX idx_reviews_product ON reviews (product_slug, status);
CREATE INDEX idx_reviews_status ON reviews (status, created_at);

-- Customer photos for a review. Files live in the MEDIA R2 bucket under reviews/<review id>/.
CREATE TABLE review_photos (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX idx_review_photos_review ON review_photos (review_id);
