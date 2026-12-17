-- Roastery factory updates: one dated report with free-form headings and points (stored as JSON),
-- so the factory can write about anything: beans, machines, training, projects.
CREATE TABLE roastery_factory_updates (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL UNIQUE,
  title      TEXT NOT NULL DEFAULT '',
  sections   TEXT NOT NULL DEFAULT '[]',
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
