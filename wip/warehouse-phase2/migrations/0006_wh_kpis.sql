-- Warehouse KPI scorecard (the KPIs sheet): KPI definitions and one value per KPI per month.
-- Average, % vs target, status and the weighted overall are worked out in worker/wh/kpis-calc.ts, never stored.

CREATE TABLE wh_kpis (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  category   TEXT NOT NULL CHECK (length(category) BETWEEN 1 AND 80),
  goal       TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 120),
  -- pct: values and target are fractions shown as % (0.013 = 1.3%); number: plain figures (cases/hour, turns); sar: amounts in SAR.
  unit       TEXT NOT NULL DEFAULT 'number' CHECK (unit IN ('pct', 'number', 'sar')),
  target     REAL NOT NULL,
  direction  TEXT NOT NULL CHECK (direction IN ('higher', 'lower')),
  weight     REAL NOT NULL CHECK (weight >= 0 AND weight <= 1),
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes      TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE wh_kpi_values (
  kpi_id     INTEGER NOT NULL REFERENCES wh_kpis(id),
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  value      REAL NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (kpi_id, month)
);
CREATE INDEX wh_kpi_values_month ON wh_kpi_values(month);

-- The eight KPIs as the sheet defines them (rows 3-10). Notes are the sheet's Notes column.
INSERT INTO wh_kpis (category, goal, name, unit, target, direction, weight, sort_order, notes) VALUES
  ('Financial', 'Reduce Logistics Costs', 'Secondary Logistics Costs vs Sales (%)', 'pct', 0.01, 'lower', 0.1, 1,
   'Target: 1%(Logistics cost maintained within budget (95% utilization) at only 1.3% of sales.. )'),
  ('Financial', 'Improve Warehouse Productivity', 'Case per labor hour (#)', 'number', 60, 'higher', 0.2, 2,
   'Average productivity achieved 62 cartons per hour, with receiving operations ranging from 60–70 cartons/hour and dispatch operations ranging from 50–60 cartons/hour.'),
  ('Financial', 'Increase Raw Material Turnover', 'Number of RM turns', 'number', 7.5, 'higher', 0.1, 3,
   'Annual target of 15 turns converted to 1.25 turns/month. Actual average turnover achieved 0.9 turn/month, driven by local items rotating 1–2 times monthly and imported items rotating every 2 months (0.5 turn/month).'),
  ('Financial', 'Improve Inventory Accuracy', 'Stock variance (SAR)', 'pct', 0.999, 'lower', 0.1, 4,
   'Target: < 30,000 SAR ( Zero inventory variance (Physical vs System Stock). )'),
  ('Financial', 'Improve Inventory Accuracy', 'Stock record Accuracy (%)', 'pct', 0.999, 'higher', 0.1, 5,
   'Inventory record accuracy maintained at 99%, with stock balances matching daily warehouse transactions.'),
  ('Customers & Partners', 'Improve Order Fulfillment And Accuracy', 'Store level OTIF', 'pct', 0.99, 'higher', 0.2, 6,
   'ensuring on-time and complete deliveries to stores.'),
  ('Internal Process', 'Optimize Warehouse Space Utilization', 'Warehouse utilization', 'pct', 0.85, 'higher', 0.1, 7,
   'Warehouse utilization maintained at 85%, providing efficient space usage while retaining operational flexibility.'),
  ('Internal Process', 'Remove SLOB', 'No SLOB stock more than 60 days', 'pct', 1, 'higher', 0.1, 8,
   'Aging stock is limited to discontinued items.');
