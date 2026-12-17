-- Warehouse branch master: one list in place of the workbook's 'No. of Branches', 'Branch & Area Management' and the
-- hidden 'Sheet1'. Counts per region and the grand total are worked out in worker/wh/branches-calc.ts, never stored.
-- The branches are loaded by scripts/wh_import/branches.py.

CREATE TABLE wh_branches (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(name) > 0),
  region       TEXT NOT NULL CHECK (region IN ('Riyadh', 'Eastern', 'Western', 'North', 'South')),
  city         TEXT NOT NULL DEFAULT '',
  area_manager TEXT NOT NULL DEFAULT '',
  rom_name     TEXT NOT NULL DEFAULT '',                -- Regional Operations Manager
  rom_phone    TEXT NOT NULL DEFAULT '',                -- '+966590401973'
  rom_email    TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_on    TEXT CHECK (closed_on IS NULL OR closed_on GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  aliases      TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(aliases) AND json_type(aliases) = 'array'), -- other spellings
  note         TEXT NOT NULL DEFAULT '',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  updated_by   INTEGER REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (status = 'closed' OR closed_on IS NULL)
);
CREATE INDEX wh_branches_region ON wh_branches(region, sort_order);
