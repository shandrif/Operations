-- Inventory department: replaces the "AI Inventory V2" artifact, phase by phase. Phase 1: stock on hand.
-- The rules that turn these rows into stock are in worker/inventory-calc.ts.

INSERT OR IGNORE INTO departments (slug, name, description)
VALUES ('inventory', 'Inventory', 'Stock on hand across all warehouses, from the Oracle reports');

-- The item/warehouse lines of the artifact's snapshot (26 Oct 2026), the model's starting point.
CREATE TABLE inv_base_lines (
  warehouse TEXT NOT NULL,
  item      TEXT NOT NULL,
  name      TEXT NOT NULL DEFAULT '',
  uom       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (warehouse, item)
);

-- Snapshot lines left out for having no 2026 movement (team rule); they come back when they move.
CREATE TABLE inv_excluded (
  warehouse TEXT NOT NULL,
  item      TEXT NOT NULL,
  PRIMARY KEY (warehouse, item)
);

-- Other item names the artifact uses to spot mugs (new items list, discontinued list).
CREATE TABLE inv_item_names (
  item TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (item, name)
);

-- Daily movements from Oracle after the snapshot: issued and received per warehouse and item.
CREATE TABLE inv_moves (
  date      TEXT NOT NULL,
  warehouse TEXT NOT NULL,
  item      TEXT NOT NULL,
  issued    REAL NOT NULL DEFAULT 0,
  received  REAL NOT NULL DEFAULT 0,
  name      TEXT NOT NULL DEFAULT '',
  uom       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (date, warehouse, item)
);

-- Each upload of Oracle's On Hand report. The latest one is the stock now; older ones are kept.
CREATE TABLE inv_onhand_uploads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_date  TEXT NOT NULL,
  file_name   TEXT NOT NULL DEFAULT '',
  line_count  INTEGER NOT NULL DEFAULT 0,
  skipped     INTEGER NOT NULL DEFAULT 0,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Quantity per warehouse, item and subinventory ('' = no subinventory) of one upload.
CREATE TABLE inv_onhand (
  upload_id    INTEGER NOT NULL REFERENCES inv_onhand_uploads(id),
  warehouse    TEXT NOT NULL,
  item         TEXT NOT NULL,
  subinventory TEXT NOT NULL DEFAULT '',
  quantity     REAL NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  uom          TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (upload_id, warehouse, item, subinventory)
);
