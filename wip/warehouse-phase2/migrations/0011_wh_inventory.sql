-- Warehouse 'Inventory Count ' (month-end physical count per item per count location, at average cost) and
-- 'Items Classification' (ABC by stock value). Values, totals, shares and the ABC class are worked out in
-- worker/wh/inventory-calc.ts, never stored.

-- The SKU master, kept up to date by each month's count upload.
CREATE TABLE wh_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE CHECK (length(code) BETWEEN 1 AND 30 AND code = upper(code)),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  unit       TEXT NOT NULL CHECK (unit IN ('PCS', 'KG', 'SRV', 'LIT', 'ROL', 'PK')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The six count columns of the sheet. Some group several warehouses; which ones is to be confirmed with the department.
CREATE TABLE wh_count_locations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);
INSERT INTO wh_count_locations (name, sort_order) VALUES
  ('Main Riyadh', 1),
  ('Riyadh Production', 2),
  ('Jeddah & Madinah', 3),
  ('Khobar', 4),
  ('Khamis', 5),
  ('Buraydah & Tabuk', 6);

-- An item is in a month's count when it has an average cost for that month (cost 0 is allowed, as in the sheet).
-- The cost is kept per month so past months keep their value when the cost changes.
CREATE TABLE wh_inv_costs (
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  item_id    INTEGER NOT NULL REFERENCES wh_items(id),
  avg_cost   REAL NOT NULL CHECK (avg_cost >= 0),
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (month, item_id)
);

-- Counted qty per item per location. Only quantities above 0 are stored; a missing row is 0.
CREATE TABLE wh_inv_counts (
  month       TEXT NOT NULL,
  item_id     INTEGER NOT NULL REFERENCES wh_items(id),
  location_id INTEGER NOT NULL REFERENCES wh_count_locations(id),
  qty         REAL NOT NULL CHECK (qty > 0),
  PRIMARY KEY (month, item_id, location_id),
  FOREIGN KEY (month, item_id) REFERENCES wh_inv_costs(month, item_id)
);
