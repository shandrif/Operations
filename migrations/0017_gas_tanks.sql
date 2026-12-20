-- Gas by tank: each tank's reading in % full, and a low level per tank below which it shows as low.
-- roastery_gas held no readings yet, so it is replaced rather than converted.
DROP TABLE roastery_gas;

CREATE TABLE roastery_gas_tanks (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  low_pct    REAL CHECK (low_pct IS NULL OR (low_pct >= 0 AND low_pct <= 100)),
  active     INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
INSERT INTO roastery_gas_tanks (name, low_pct, sort_order) VALUES ('Tank 1', 20, 1), ('Tank 2', 20, 2);

CREATE TABLE roastery_gas (
  id         INTEGER PRIMARY KEY,
  tank_id    INTEGER NOT NULL REFERENCES roastery_gas_tanks(id),
  date       TEXT NOT NULL,
  pct        REAL NOT NULL CHECK (pct >= 0 AND pct <= 100),
  note       TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_gas_tank_date ON roastery_gas (tank_id, date);
