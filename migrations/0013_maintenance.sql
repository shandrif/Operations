-- Roastery maintenance. Jobs: planned date against the day the job was actually done.
-- Downtime: each time a machine stopped, why, when it was back up and what fixed it.
-- Machines are named, not linked: the roasters and any other equipment (grinders, packing machines).
CREATE TABLE roastery_maint_jobs (
  id           INTEGER PRIMARY KEY,
  machine      TEXT NOT NULL,
  job          TEXT NOT NULL,
  planned_date TEXT NOT NULL,
  done_date    TEXT,
  done_by      TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_maint_jobs_planned ON roastery_maint_jobs (planned_date);

CREATE TABLE roastery_downtime (
  id         INTEGER PRIMARY KEY,
  machine    TEXT NOT NULL,
  down_at    TEXT NOT NULL,  -- YYYY-MM-DDTHH:MM, Saudi time
  up_at      TEXT,           -- empty while the machine is still down
  reason     TEXT NOT NULL,
  fix        TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_downtime_down ON roastery_downtime (down_at);
