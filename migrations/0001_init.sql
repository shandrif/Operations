-- Core tables: departments, users, audit log.

CREATE TABLE departments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  email                TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                 TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  role                 TEXT NOT NULL CHECK (role IN ('admin', 'manager')),
  department_id        INTEGER REFERENCES departments(id),
  active               INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  last_login_at        TEXT,
  created_at           TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((role = 'admin' AND department_id IS NULL) OR (role = 'manager' AND department_id IS NOT NULL))
);

-- One active manager per department.
CREATE UNIQUE INDEX users_one_manager_per_dept
  ON users(department_id) WHERE role = 'manager' AND active = 1;

CREATE TABLE audit_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            TEXT NOT NULL DEFAULT (datetime('now')),
  user_id       INTEGER REFERENCES users(id),
  department_id INTEGER REFERENCES departments(id),
  action        TEXT NOT NULL,
  entity        TEXT NOT NULL,
  entity_id     INTEGER,
  details       TEXT
);
CREATE INDEX audit_log_at ON audit_log(at DESC);
CREATE INDEX audit_log_dept ON audit_log(department_id, at DESC);

INSERT INTO departments (slug, name, description)
VALUES ('roastery', 'Roastery', 'Green coffee, roasting batches and roasted stock');
