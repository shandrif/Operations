-- Warehouse dead stock: the monthly inputs of the workbook's 'Dead Stock' sheet. Only inputs are stored; recoverable
-- value, percentages, line values, subtotals and the check against the recoverable figure are worked out in
-- worker/wh/deadstock-calc.ts.

-- The month's headline figures (the sheet's KPI block). Blank (NULL) means not entered yet, never 0.
CREATE TABLE wh_deadstock_months (
  month            TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  total_value      REAL CHECK (total_value IS NULL OR total_value >= 0),           -- total dead stock, SAR
  value_at_risk    REAL CHECK (value_at_risk IS NULL OR value_at_risk >= 0),       -- SAR
  write_off        REAL CHECK (write_off IS NULL OR write_off >= 0),               -- SAR
  stock_lines      INTEGER CHECK (stock_lines IS NULL OR stock_lines >= 0),
  pallets          REAL CHECK (pallets IS NULL OR pallets >= 0),                   -- dead stock pallets
  pallets_freed    REAL CHECK (pallets_freed IS NULL OR pallets_freed >= 0),       -- pallets freed by the write-off
  pending_disposal INTEGER CHECK (pending_disposal IS NULL OR pending_disposal >= 0), -- items pending disposal approval
  written_off_done REAL CHECK (written_off_done IS NULL OR written_off_done >= 0), -- written off, completed, SAR
  note             TEXT NOT NULL DEFAULT '',
  updated_by       INTEGER REFERENCES users(id),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Value at risk by days to expiry, one row per bucket per month.
CREATE TABLE wh_deadstock_buckets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  label      TEXT NOT NULL CHECK (length(label) > 0),
  from_days  INTEGER,
  to_days    INTEGER,
  value      REAL CHECK (value IS NULL OR value >= 0),                             -- SAR
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (from_days IS NULL OR to_days IS NULL OR from_days <= to_days),
  UNIQUE (month, label)
);

-- The recoverable stock list: what is sold, returned, transferred or used instead of written off.
CREATE TABLE wh_deadstock_actions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  grp        TEXT NOT NULL CHECK (grp IN ('return_sell', 'transfer', 'internal', 'expected')),
  item       TEXT NOT NULL CHECK (length(item) > 0),
  action     TEXT NOT NULL DEFAULT '',                                             -- recommended action, free text
  qty        REAL NOT NULL CHECK (qty >= 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),                                -- SAR
  basis      TEXT NOT NULL DEFAULT 'full' CHECK (basis IN ('full', 'expected')),   -- full stock / expected consumption
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'written_off')),
  note       TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX wh_deadstock_actions_month ON wh_deadstock_actions(month, grp, sort_order);
