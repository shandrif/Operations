-- Procurement: Oracle's weekly Pending PRs and Pending POs exports. Every report is kept, one per kind and date.
INSERT OR IGNORE INTO departments (slug, name, description)
VALUES ('procurement', 'Procurement', 'Pending purchase requisitions and orders, from the weekly Oracle reports');

CREATE TABLE proc_uploads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('pr', 'po')),
  report_date TEXT NOT NULL,
  file_name   TEXT NOT NULL,
  documents   INTEGER NOT NULL, -- requisitions or orders
  lines       INTEGER NOT NULL, -- rows in the file
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, report_date)
);

CREATE TABLE proc_pr_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id   INTEGER NOT NULL REFERENCES proc_uploads(id) ON DELETE CASCADE,
  requisition TEXT NOT NULL,
  line        INTEGER NOT NULL,
  item        TEXT NOT NULL,
  description TEXT NOT NULL,
  requester   TEXT NOT NULL,
  quantity    REAL NOT NULL,
  uom         TEXT NOT NULL,
  currency    TEXT NOT NULL,
  location    TEXT NOT NULL,
  buyer       TEXT NOT NULL, -- empty: no buyer assigned
  category    TEXT NOT NULL,
  created     TEXT NOT NULL
);
CREATE INDEX proc_pr_lines_upload ON proc_pr_lines(upload_id);

CREATE TABLE proc_po_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id   INTEGER NOT NULL REFERENCES proc_uploads(id) ON DELETE CASCADE,
  order_no    TEXT NOT NULL,
  description TEXT NOT NULL,
  supplier    TEXT NOT NULL,
  amount      REAL NOT NULL,
  currency    TEXT NOT NULL,
  status      TEXT NOT NULL,
  created     TEXT NOT NULL,
  buyer       TEXT NOT NULL,
  requisition TEXT NOT NULL -- "Multiple" when the order covers several
);
CREATE INDEX proc_po_lines_upload ON proc_po_lines(upload_id);
