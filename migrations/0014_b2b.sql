-- B2B: which products are B2B items, and how much of each was sold per month (typed in).
-- Produced comes from roastery_production; the B2B tab shows produced, sold and the difference.
ALTER TABLE roastery_products ADD COLUMN b2b INTEGER NOT NULL DEFAULT 0;

CREATE TABLE roastery_b2b_sales (
  month      TEXT NOT NULL,  -- YYYY-MM
  product_id INTEGER NOT NULL REFERENCES roastery_products(id),
  quantity   REAL NOT NULL CHECK (quantity >= 0),  -- in the product's unit
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (month, product_id)
);
