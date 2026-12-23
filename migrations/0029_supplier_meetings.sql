-- Supplier meetings: asked with each week's Procurement upload.
CREATE TABLE proc_meetings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier   TEXT NOT NULL,
  date       TEXT NOT NULL,
  notes      TEXT NOT NULL, -- the editor's document as JSON, only the toolbar's formatting (worker/meetings.ts)
  notes_text TEXT NOT NULL, -- the same as plain text
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX proc_meetings_date ON proc_meetings(date DESC);

-- The answer to "Did you meet any suppliers this week?", once per HM week (Sunday to Saturday).
CREATE TABLE proc_meeting_answers (
  week_start   TEXT PRIMARY KEY,
  report_date  TEXT NOT NULL,
  had_meetings INTEGER NOT NULL,
  answered_by  INTEGER REFERENCES users(id),
  answered_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
