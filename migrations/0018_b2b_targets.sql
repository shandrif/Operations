-- B2B as the roastery's B2B target sheet: per month and B2B item, pieces required and pieces completed, both typed.
-- roastery_b2b_sales held no figures yet, so it is replaced rather than converted.
DROP TABLE roastery_b2b_sales;

CREATE TABLE roastery_b2b (
  month      TEXT NOT NULL,  -- YYYY-MM
  product_id INTEGER NOT NULL REFERENCES roastery_products(id),
  required   REAL CHECK (required IS NULL OR required >= 0),   -- in the product's unit
  completed  REAL CHECK (completed IS NULL OR completed >= 0),
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (month, product_id),
  CHECK (required IS NOT NULL OR completed IS NOT NULL)
);

-- The B2B items and December 2026 figures from B2B_Dec_Target_250g.xlsx, matched to products by SKU.
CREATE TABLE b2b_load (code TEXT, sheet_name TEXT, required REAL, completed REAL);
INSERT INTO b2b_load VALUES
  ('WP01010011', 'Ethiopia 250g', 83880, 55224),
  ('WP01010009', 'Colombia 250g', 46600, 39960),
  ('WP01010010', 'Brazil 250g', 41490, 46540),
  ('WP01020042', 'Uganda Manansi 250g', 11184, 3888),
  ('WP01020038', 'Passion Fruit 250g', 2928, 0),
  ('WP01020037', 'Banko gotiti 250g', 2232, 0),
  ('WP01020039', 'Golden Fruit 250g', 1586, 0),
  ('WP01020036', 'Costarica 250g', 120, 0),
  ('WP01010007', 'UFO Ethiopia', 12815, 4000),
  ('WP01010008', 'UFO Blend', 12815, 12000);

INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
SELECT NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'update', 'product', p.id,
       json_object('before', json_object('b2b', json('false')), 'after', json_object('b2b', json('true')), 'source', 'B2B_Dec_Target_250g.xlsx')
FROM b2b_load l JOIN roastery_products p ON p.code = l.code WHERE p.b2b = 0;
UPDATE roastery_products SET b2b = 1 WHERE code IN (SELECT code FROM b2b_load);

INSERT INTO roastery_b2b (month, product_id, required, completed)
SELECT '2026-12', p.id, l.required, l.completed FROM b2b_load l JOIN roastery_products p ON p.code = l.code;
INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details)
SELECT NULL, (SELECT id FROM departments WHERE slug = 'roastery'), 'update', 'B2B', NULL,
       json_object('month', '2026-12', 'source', 'B2B_Dec_Target_250g.xlsx',
         'changes', (SELECT json_group_array(json_object('product_id', p.id, 'item', l.sheet_name, 'required', l.required, 'completed', l.completed))
                     FROM b2b_load l JOIN roastery_products p ON p.code = l.code));
DROP TABLE b2b_load;
