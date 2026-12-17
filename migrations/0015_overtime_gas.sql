-- Overtime: who worked extra hours, on which day, how many and why.
CREATE TABLE roastery_overtime (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  date        TEXT NOT NULL,
  hours       REAL NOT NULL CHECK (hours > 0 AND hours <= 24),
  reason      TEXT NOT NULL,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_overtime_date ON roastery_overtime (date);

-- Gas available in the roastery: each time someone reads how much is left.
CREATE TABLE roastery_gas (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  amount     REAL NOT NULL CHECK (amount >= 0),
  unit       TEXT NOT NULL CHECK (unit IN ('kg', 'L', '%', 'cylinders')),
  note       TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_gas_date ON roastery_gas (date);
