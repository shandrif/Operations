-- Green bean samples sent by suppliers: what it is, when it came, the cupping score and whether it was approved.
CREATE TABLE roastery_green_samples (
  id            INTEGER PRIMARY KEY,
  origin        TEXT NOT NULL,
  supplier      TEXT NOT NULL DEFAULT '',
  lot           TEXT NOT NULL DEFAULT '',
  process       TEXT NOT NULL DEFAULT '',
  grade         TEXT NOT NULL DEFAULT '',
  received_date TEXT,
  bean_status   TEXT NOT NULL DEFAULT '',
  result        TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'approved', 'not_approved')),
  cupping_score REAL CHECK (cupping_score IS NULL OR (cupping_score >= 0 AND cupping_score <= 100)),
  note          TEXT NOT NULL DEFAULT '',
  sheet_key     TEXT, -- the sheet row an uploaded sample came from (see sheetKey); empty for samples added by hand
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX roastery_green_samples_received ON roastery_green_samples (received_date);
CREATE INDEX roastery_green_samples_sheet ON roastery_green_samples (sheet_key);
