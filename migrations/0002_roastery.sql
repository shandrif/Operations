-- Roastery Version 1: the same data the roastery kept in its three Excel files.

-- Products as in the monthly production template. kg_per_unit converts a quantity to tons;
-- NULL means the product is not counted in tons (UFO drip bags, cold brew), as in the daily report.
CREATE TABLE roastery_products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  old_code    TEXT,
  name        TEXT NOT NULL,
  unit        TEXT NOT NULL CHECK (unit IN ('kg', 'pcs', 'L')),
  kg_per_unit REAL,
  active      INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- Daily output per product, in the product's unit.
CREATE TABLE roastery_production (
  date       TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES roastery_products(id),
  quantity   REAL NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date, product_id)
);

CREATE TABLE roastery_days (
  date    TEXT PRIMARY KEY,
  day_off INTEGER NOT NULL DEFAULT 0,
  note    TEXT NOT NULL DEFAULT ''
);

-- Stock on hand: groups carry the monthly target used for days on hand.
CREATE TABLE roastery_stock_groups (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  kind           TEXT NOT NULL CHECK (kind IN ('green', 'roasted')),
  name           TEXT NOT NULL,
  unit           TEXT NOT NULL CHECK (unit IN ('kg', 'pcs')),
  monthly_target REAL,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kind, name)
);

CREATE TABLE roastery_stock_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id   INTEGER NOT NULL REFERENCES roastery_stock_groups(id),
  name       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (group_id, name)
);

CREATE TABLE roastery_stock_levels (
  item_id    INTEGER NOT NULL REFERENCES roastery_stock_items(id),
  date       TEXT NOT NULL,
  quantity   REAL NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (item_id, date)
);

-- Green bean orders in the pipeline.
CREATE TABLE roastery_orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id    INTEGER REFERENCES roastery_stock_groups(id),
  description TEXT NOT NULL,
  supplier    TEXT NOT NULL DEFAULT '',
  containers  REAL,
  eta         TEXT,
  status      TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'on_the_way', 'arrived', 'cancelled')),
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Weekly report figures that are typed in (output tons come from daily production).
CREATE TABLE roastery_weeks (
  week_start       TEXT PRIMARY KEY,
  weekly_tons      REAL,
  planned_tons     REAL,
  rejected_batches INTEGER,
  note             TEXT NOT NULL DEFAULT ''
);
