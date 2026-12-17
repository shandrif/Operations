-- Roasting batches: day by day, machine by machine, with machine hours and labour,
-- so the roastery can report kg per machine hour, kg per labour hour and capacity use.
CREATE TABLE roastery_machines (
  id                INTEGER PRIMARY KEY,
  name              TEXT NOT NULL UNIQUE,
  batch_capacity_kg REAL,
  batches_per_hour  REAL,
  active            INTEGER NOT NULL DEFAULT 1,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  note              TEXT NOT NULL DEFAULT ''
);
INSERT INTO roastery_machines (name, sort_order) VALUES ('Loring S70', 1), ('Probat', 2);

CREATE TABLE roastery_machine_days (
  date            TEXT NOT NULL,
  machine_id      INTEGER NOT NULL REFERENCES roastery_machines(id),
  planned_hours   REAL,
  running_hours   REAL,
  downtime_hours  REAL,
  downtime_reason TEXT NOT NULL DEFAULT '',
  updated_by      INTEGER REFERENCES users(id),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date, machine_id)
);

CREATE TABLE roastery_batches (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  machine_id INTEGER NOT NULL REFERENCES roastery_machines(id),
  seq        INTEGER NOT NULL,
  bean       TEXT NOT NULL DEFAULT '',
  green_kg   REAL,
  roasted_kg REAL,
  rejected   INTEGER NOT NULL DEFAULT 0,
  note       TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_batches_date ON roastery_batches (date, machine_id, seq);

CREATE TABLE roastery_labour_days (
  date         TEXT PRIMARY KEY,
  people       REAL,
  labour_hours REAL,
  note         TEXT NOT NULL DEFAULT '',
  updated_by   INTEGER REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
