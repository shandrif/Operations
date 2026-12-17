-- Warehouse stock & logistics: the monthly inputs of the 'Logistics vs. Sales', 'Stock &logistic Value' and '2025'
-- sheets, and the logistics contractor's invoice lines (the hidden Sheet9). Only inputs are stored; percentages,
-- variance, stock change and turns are worked out in worker/wh/finance-calc.ts.

-- One row per month. Blank (NULL) means not entered yet, never 0.
CREATE TABLE wh_finance_months (
  month          TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  sales          REAL CHECK (sales IS NULL OR sales >= 0),           -- company sales, SAR
  logistics_cost REAL CHECK (logistics_cost IS NULL OR logistics_cost >= 0), -- logistics invoice excl. VAT, SAR
  ship_cost      REAL CHECK (ship_cost IS NULL OR ship_cost >= 0),   -- shipping / freight, SAR
  budget_old     REAL CHECK (budget_old IS NULL OR budget_old >= 0), -- logistics budget before the cut, SAR
  budget_new     REAL CHECK (budget_new IS NULL OR budget_new >= 0), -- approved logistics budget, SAR
  closing_stock  REAL CHECK (closing_stock IS NULL OR closing_stock >= 0), -- month-end stock value, SAR
  branches       INTEGER CHECK (branches IS NULL OR branches >= 0),  -- branches served
  purchases      REAL CHECK (purchases IS NULL OR purchases >= 0),   -- RM purchases for stock turns, SAR
  note           TEXT NOT NULL DEFAULT '',
  updated_by     INTEGER REFERENCES users(id),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The month's logistics invoice, one row per route and truck type.
CREATE TABLE wh_logistics_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  month       TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  line_no     INTEGER NOT NULL CHECK (line_no > 0),
  description TEXT NOT NULL CHECK (length(description) > 0),
  branches    INTEGER CHECK (branches IS NULL OR branches >= 0),
  trips       REAL NOT NULL CHECK (trips >= 0),
  unit_price  REAL NOT NULL CHECK (unit_price >= 0),               -- price per truck or per trip, SAR excl. VAT
  updated_by  INTEGER REFERENCES users(id),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX wh_logistics_lines_month ON wh_logistics_lines(month, line_no);
