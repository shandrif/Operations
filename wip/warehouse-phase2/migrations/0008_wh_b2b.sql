-- B2B sales: the 'B2B' sheet (monthly qty and net sales by customer and by product) and the 'B2B Sales' sheet
-- (customer x product monthly qty with a total net sales per line). The figures come from the ERP. Only inputs are
-- stored; totals, shares, VAT and the product vs customer check are worked out in worker/wh/b2b-calc.ts.
-- Quantities and sales may be negative: returns and credit notes.

-- B2B customers. name is shown in the app (English); erp_name is the name exactly as the ERP report has it.
CREATE TABLE wh_b2b_customers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE CHECK (length(name) > 0),
  erp_name   TEXT NOT NULL UNIQUE CHECK (length(erp_name) > 0),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- B2B products (ERP items) with their category from 'B2B Sales' (blank when the sheet gives none).
CREATE TABLE wh_b2b_products (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE CHECK (length(name) > 0),
  erp_name   TEXT NOT NULL UNIQUE CHECK (length(erp_name) > 0),
  category   TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- 'B2B' customer block: one row per customer and month. A blank cell is NULL, never 0.
CREATE TABLE wh_b2b_customer_months (
  customer_id INTEGER NOT NULL REFERENCES wh_b2b_customers(id),
  month       TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  qty         INTEGER CHECK (qty IS NULL OR qty BETWEEN -100000000 AND 100000000),
  net_sales   REAL CHECK (net_sales IS NULL OR net_sales BETWEEN -1e12 AND 1e12), -- SAR excl. VAT
  note        TEXT NOT NULL DEFAULT '',
  updated_by  INTEGER REFERENCES users(id),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (customer_id, month),
  CHECK (qty IS NOT NULL OR net_sales IS NOT NULL OR note <> '')
);
CREATE INDEX wh_b2b_customer_months_month ON wh_b2b_customer_months(month);

-- 'B2B' product block: one row per product and month.
CREATE TABLE wh_b2b_product_months (
  product_id INTEGER NOT NULL REFERENCES wh_b2b_products(id),
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  qty        INTEGER CHECK (qty IS NULL OR qty BETWEEN -100000000 AND 100000000),
  net_sales  REAL CHECK (net_sales IS NULL OR net_sales BETWEEN -1e12 AND 1e12),
  note       TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (product_id, month),
  CHECK (qty IS NOT NULL OR net_sales IS NOT NULL OR note <> '')
);
CREATE INDEX wh_b2b_product_months_month ON wh_b2b_product_months(month);

-- 'B2B Sales': one line per year, customer and product, with the line's total net sales for the period the
-- ERP report covered (sales_through, e.g. '2026-08-17'). The sheet has no monthly sales split.
CREATE TABLE wh_b2b_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  year          TEXT NOT NULL CHECK (year GLOB '[0-9][0-9][0-9][0-9]'),
  customer_id   INTEGER NOT NULL REFERENCES wh_b2b_customers(id),
  product_id    INTEGER NOT NULL REFERENCES wh_b2b_products(id),
  total_sales   REAL CHECK (total_sales IS NULL OR total_sales BETWEEN -1e12 AND 1e12),
  sales_through TEXT CHECK (sales_through IS NULL OR (sales_through GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND substr(sales_through, 1, 4) = year)),
  updated_by    INTEGER REFERENCES users(id),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (year, customer_id, product_id)
);

-- The line's quantity per month (Jan..Dec of the line's year). Blank months have no row.
CREATE TABLE wh_b2b_line_months (
  line_id    INTEGER NOT NULL REFERENCES wh_b2b_lines(id) ON DELETE CASCADE,
  month      TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  qty        INTEGER NOT NULL CHECK (qty BETWEEN -100000000 AND 100000000),
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (line_id, month)
);
