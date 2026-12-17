-- Warehouse daily IN & OUT (monthly averages per warehouse, staffing) and capacity & utilization (weekly pallets).
-- Net, totals, x30, cartons per hour, utilization and spare pallets are worked out in worker/wh/flow-calc.ts, never stored.

-- Master data on the warehouse list: floor area and pallet capacity, and which warehouses each report lists.
ALTER TABLE wh_warehouses ADD COLUMN area_m2 REAL CHECK (area_m2 IS NULL OR area_m2 >= 0);
ALTER TABLE wh_warehouses ADD COLUMN capacity_pallets INTEGER CHECK (capacity_pallets IS NULL OR capacity_pallets >= 0);
ALTER TABLE wh_warehouses ADD COLUMN in_capacity INTEGER NOT NULL DEFAULT 0 CHECK (in_capacity IN (0, 1));
ALTER TABLE wh_warehouses ADD COLUMN in_flow INTEGER NOT NULL DEFAULT 0 CHECK (in_flow IN (0, 1));

-- Warehouses the two sheets name that the app did not have. They do not count mugs or ship, so the count link hides them.
INSERT OR IGNORE INTO wh_warehouses (name, region, counts_mugs, ships, sort_order) VALUES
  ('Riyadh Maintenance WH', 'Central', 0, 0, 12),
  ('Event', 'Central', 0, 0, 13),
  ('Riyadh Maintenance WH 1', 'Central', 0, 0, 14),
  ('Riyadh Maintenance WH 2', 'Central', 0, 0, 15),
  ('Riyadh New WH', 'Central', 0, 0, 16);

-- Daily IN & OUT lists these ten (the sheet spells Al-Sulay as 'Al-Sulaiy').
UPDATE wh_warehouses SET in_flow = 1 WHERE name IN (
  'Al-Sulay Operations WH', 'Riyadh Production WH', 'Riyadh Maintenance WH', 'Event', 'Jeddah WH',
  'Madinah WH', 'Tabuk WH', 'Buraydah WH', 'Khobar WH', 'Khamis Mushait WH');

-- Capacity & Utilization lists these eleven, with their area (m2) and capacity (pallets) as of Week 3 Nov 2026.
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 1400, capacity_pallets = 1200 WHERE name = 'Al-Sulay Operations WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 1150, capacity_pallets = 1000 WHERE name = 'Riyadh Production WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 600, capacity_pallets = 310 WHERE name = 'Riyadh Maintenance WH 1';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 600, capacity_pallets = 310 WHERE name = 'Riyadh Maintenance WH 2';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 3000, capacity_pallets = 1700 WHERE name = 'Riyadh New WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 180, capacity_pallets = 100 WHERE name = 'Madinah WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 2600, capacity_pallets = 2050 WHERE name = 'Jeddah New WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 180, capacity_pallets = 100 WHERE name = 'Tabuk WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 120, capacity_pallets = 80 WHERE name = 'Buraydah WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 330, capacity_pallets = 180 WHERE name = 'Khobar WH';
UPDATE wh_warehouses SET in_capacity = 1, area_m2 = 540, capacity_pallets = 310 WHERE name = 'Khamis Mushait WH';

-- One row per warehouse per month: the average day as typed in the sheet.
-- served_branches is per region in the sheet; it is kept on the region's first warehouse.
-- cartons_pct / pallets_pct are the sheet's typed G and K columns, kept as entered until their meaning is confirmed.
CREATE TABLE wh_flow_monthly (
  month            TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  warehouse_id     INTEGER NOT NULL REFERENCES wh_warehouses(id),
  served_branches  INTEGER CHECK (served_branches IS NULL OR served_branches >= 0),
  daily_deliveries REAL CHECK (daily_deliveries IS NULL OR daily_deliveries >= 0),
  out_cartons      REAL CHECK (out_cartons IS NULL OR out_cartons >= 0),
  in_cartons       REAL CHECK (in_cartons IS NULL OR in_cartons >= 0),
  out_pallets      REAL CHECK (out_pallets IS NULL OR out_pallets >= 0),
  in_pallets       REAL CHECK (in_pallets IS NULL OR in_pallets >= 0),
  cartons_pct      REAL CHECK (cartons_pct IS NULL OR cartons_pct >= 0),
  pallets_pct      REAL CHECK (pallets_pct IS NULL OR pallets_pct >= 0),
  note             TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  updated_by       INTEGER REFERENCES users(id),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (month, warehouse_id)
);

-- The month's staffing figures behind the cartons-per-hour tables, and the typed % in the totals row (G14, K14).
CREATE TABLE wh_flow_staffing (
  month             TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  wh_workers        INTEGER NOT NULL CHECK (wh_workers >= 0),
  helpers           INTEGER NOT NULL CHECK (helpers >= 0),
  shift_hours       REAL NOT NULL CHECK (shift_hours >= 0 AND shift_hours <= 24),
  receiving_hours   REAL NOT NULL CHECK (receiving_hours >= 0 AND receiving_hours <= 24),
  picking_hours     REAL NOT NULL CHECK (picking_hours >= 0 AND picking_hours <= 24),
  target_cph        REAL NOT NULL CHECK (target_cph >= 0),
  cartons_pct_total REAL CHECK (cartons_pct_total IS NULL OR cartons_pct_total >= 0),
  pallets_pct_total REAL CHECK (pallets_pct_total IS NULL OR pallets_pct_total >= 0),
  updated_by        INTEGER REFERENCES users(id),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Actual pallets in stock per warehouse per HM week (keyed by its Sunday). capacity_pallets is the warehouse's
-- capacity when the stock was entered, so past weeks keep their utilization when the master changes.
CREATE TABLE wh_capacity_weekly (
  week             TEXT NOT NULL CHECK (week GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND strftime('%w', week) = '0'),
  warehouse_id     INTEGER NOT NULL REFERENCES wh_warehouses(id),
  stock_pallets    INTEGER NOT NULL CHECK (stock_pallets >= 0),
  capacity_pallets INTEGER CHECK (capacity_pallets IS NULL OR capacity_pallets >= 0),
  updated_by       INTEGER REFERENCES users(id),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (week, warehouse_id)
);
CREATE INDEX wh_capacity_weekly_week ON wh_capacity_weekly(week);
