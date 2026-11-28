-- Advance payment for customers who returned an order before.
-- advance_status: awaiting (customer says they paid, admin has not checked yet), paid (admin confirmed), rejected
ALTER TABLE orders ADD COLUMN advance_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN advance_ref TEXT;
ALTER TABLE orders ADD COLUMN advance_status TEXT;
