-- Inventory keeps the team's data as the AI Inventory V2 artifact did: documents by collection (uploads, settings,
-- decisions, delivery plans, campaigns, overrides). The model snapshot (history to 26 Oct 2026) is in KV.
-- The first version's tables are replaced.
DROP TABLE IF EXISTS inv_onhand;
DROP TABLE IF EXISTS inv_onhand_uploads;
DROP TABLE IF EXISTS inv_moves;
DROP TABLE IF EXISTS inv_item_names;
DROP TABLE IF EXISTS inv_excluded;
DROP TABLE IF EXISTS inv_base_lines;

CREATE TABLE inv_docs (
  col        TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER REFERENCES users(id),
  PRIMARY KEY (col, id)
);
