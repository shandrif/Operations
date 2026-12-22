-- The AI assistant's questions and answers. Also how the daily question limit is counted.
CREATE TABLE assistant_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  user_id INTEGER NOT NULL REFERENCES users(id),
  question TEXT NOT NULL,
  answer TEXT,
  source TEXT,
  tools TEXT,
  ok INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX assistant_log_at ON assistant_log(at);
