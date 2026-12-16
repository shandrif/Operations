-- Warehouse department: daily mug count and shipments, entered by the warehouse team through a shared link.

INSERT OR IGNORE INTO departments (slug, name, description)
VALUES ('warehouse', 'Warehouse', 'Daily mug stock and shipments across all warehouses');

-- Warehouses as the team's sheets list them: mug count columns and shipment rows.
CREATE TABLE wh_warehouses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  region      TEXT NOT NULL DEFAULT '',
  counts_mugs INTEGER NOT NULL DEFAULT 0,
  ships       INTEGER NOT NULL DEFAULT 0,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
INSERT INTO wh_warehouses (name, region, counts_mugs, ships, sort_order) VALUES
  ('Riyadh WH', 'Central', 1, 0, 1),
  ('Al-Sulay Operations WH', 'Central', 0, 1, 2),
  ('Riyadh Production WH', 'Central', 0, 1, 3),
  ('Jeddah WH', 'Western', 1, 0, 4),
  ('Jeddah Old WH', 'Western', 0, 1, 5),
  ('Jeddah New WH', 'Western', 0, 1, 6),
  ('Madinah WH', 'Western', 1, 1, 7),
  ('Khamis Mushait WH', 'Southern', 1, 1, 8),
  ('Khobar WH', 'Eastern', 1, 1, 9),
  ('Buraydah WH', 'Northern', 1, 1, 10),
  ('Tabuk WH', 'Northern', 1, 1, 11);

-- The mug list; the warehouse manager adds and removes mugs, removed ones keep their history.
CREATE TABLE wh_mugs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  category   TEXT NOT NULL CHECK (category IN ('hot', 'cold', 'stanley')),
  name       TEXT NOT NULL UNIQUE,
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
INSERT INTO wh_mugs (category, name, sort_order) VALUES
  ('hot', 'Hot mug black', 1),
  ('hot', 'Hot mug green', 2),
  ('hot', 'Hot mug beige', 3),
  ('hot', 'Purpul Hot mug', 4),
  ('hot', 'ND Hot mug', 5),
  ('hot', 'Light Pink hot Hot', 6),
  ('hot', 'Tuscn Hot', 7),
  ('hot', 'Power Hot', 8),
  ('hot', 'OLD HOT MUG – AL HARAM BLACK', 9),
  ('hot', 'OLD HOT MUG – AL HARAM GREEN', 10),
  ('hot', 'OLD HOT MUG – AL HARAM BEIGE', 11),
  ('hot', 'Light Pink hot and Cold', 12),
  ('hot', 'Purpul Hot & cold', 13),
  ('hot', 'Brown Hot & cold KHOZAMA', 14),
  ('hot', 'Peach Hot and cold', 15),
  ('hot', 'Blue Hot and cold', 16),
  ('hot', 'Yellow hot and cold', 17),
  ('hot', 'Voilate Hot and cold JACARANDA', 18),
  ('hot', 'WINETR CHERRY MUG', 19),
  ('hot', 'ESPRESSO MUG', 20),
  ('hot', 'Haram Mug Black', 21),
  ('hot', 'Haram Mug Beige', 22),
  ('hot', 'Haram Mug Green', 23),
  ('hot', 'Hot & Cold Mug Light Green', 24),
  ('hot', 'Hot & Cold Mug Beige', 25),
  ('hot', 'Hot & Cold Mug Black', 26),
  ('hot', 'Matcha MUG', 27),
  ('hot', 'Sanad Mug Sky', 28),
  ('hot', 'Sanad Mug Garden', 29),
  ('hot', 'Lime Mug', 30),
  ('cold', 'Cold mug black', 1),
  ('cold', 'Cold mug green', 2),
  ('cold', 'Cold mug beige', 3),
  ('cold', 'Purpul Cold Mug', 4),
  ('cold', 'ND Cold mug', 5),
  ('cold', 'Light Pink cold', 6),
  ('cold', 'Tuscun Cold', 7),
  ('cold', 'Power COLD', 8),
  ('cold', 'Peach cold', 9),
  ('cold', 'Blue cold', 10),
  ('cold', 'Yellow cold', 11),
  ('stanley', '20oz Mug Peach', 1),
  ('stanley', '20oz Mug Beige', 2),
  ('stanley', 'Stanley Mug - Yellow 20oz', 3),
  ('stanley', 'Stanley Mug - Blue 20oz', 4),
  ('stanley', 'Stanley Winter - Black 20oz', 5),
  ('stanley', 'Stanley Winter - Cherry 20oz', 6),
  ('stanley', 'Stanley Winter - Espresso 20oz', 7),
  ('stanley', '40oz Mug Beige', 8),
  ('stanley', '40oz Mug Peach', 9),
  ('stanley', 'Stanley Mug - Blue 40oz', 10),
  ('stanley', 'Stanley Mug - Yellow 40oz', 11),
  ('stanley', 'Stanley Winter - Black 40oz', 12),
  ('stanley', 'Stanley Winter - Cherry 40oz', 13),
  ('stanley', 'Stanley Winter - Espresso 40oz', 14);

-- One count per mug, warehouse and day. counted_by is the name typed on the count link.
CREATE TABLE wh_mug_counts (
  mug_id       INTEGER NOT NULL REFERENCES wh_mugs(id),
  warehouse_id INTEGER NOT NULL REFERENCES wh_warehouses(id),
  date         TEXT NOT NULL,
  quantity     REAL NOT NULL,
  counted_by   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mug_id, warehouse_id, date)
);
CREATE INDEX wh_mug_counts_date ON wh_mug_counts (date);

-- Daily shipments per warehouse. Delayed = orders - on time.
CREATE TABLE wh_shipments (
  warehouse_id INTEGER NOT NULL REFERENCES wh_warehouses(id),
  date         TEXT NOT NULL,
  orders       INTEGER NOT NULL,
  on_time      INTEGER NOT NULL,
  emergency    INTEGER NOT NULL DEFAULT 0,
  reason       TEXT NOT NULL DEFAULT '',
  entered_by   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (warehouse_id, date),
  CHECK (on_time <= orders)
);

-- On Time Ordering: one row per order date, delivery the next day, target time 09:00.
CREATE TABLE wh_ordering (
  date       TEXT PRIMARY KEY,
  order_time TEXT,
  remarks    TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The shared count link, one per department. Anyone with the link can enter counts, so it can be replaced.
CREATE TABLE count_links (
  department_id INTEGER PRIMARY KEY REFERENCES departments(id),
  token         TEXT NOT NULL UNIQUE,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
