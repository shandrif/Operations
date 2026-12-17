-- Packaging: what was packed each day, for which product and from which roast date,
-- and the packaging material (bags, labels, valves, cartons) it used.
CREATE TABLE roastery_packing_days (
  date       TEXT PRIMARY KEY,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE roastery_packing (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES roastery_products(id),
  quantity   REAL NOT NULL,
  roast_date TEXT,
  note       TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id)
);
CREATE INDEX roastery_packing_date ON roastery_packing (date, seq);

CREATE TABLE roastery_pack_materials (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  unit       TEXT NOT NULL DEFAULT 'pcs',
  low_level  REAL,
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  note       TEXT NOT NULL DEFAULT ''
);

-- How much of each material one unit of a product uses. A recipe has versions: each version is in force from
-- from_date until the product's next version, so changing a recipe never changes the material packing already used.
CREATE TABLE roastery_pack_recipe (
  product_id  INTEGER NOT NULL REFERENCES roastery_products(id),
  from_date   TEXT NOT NULL,
  material_id INTEGER NOT NULL REFERENCES roastery_pack_materials(id),
  per_unit    REAL NOT NULL,
  PRIMARY KEY (product_id, from_date, material_id)
);

-- Material received, and stock counts.
CREATE TABLE roastery_pack_material_moves (
  id          INTEGER PRIMARY KEY,
  material_id INTEGER NOT NULL REFERENCES roastery_pack_materials(id),
  date        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('received', 'count')),
  quantity    REAL NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_pack_moves_material ON roastery_pack_material_moves (material_id, date);
