// B2B sales: monthly qty and net sales by customer and by product (the 'B2B' sheet) and customer x product monthly
// qty lines with a period net sales total (the 'B2B Sales' sheet). Figures come from the ERP report; the manager
// types or corrects them here. Mounted at /api/warehouse/b2b.
import { Hono } from 'hono';
import { body, fail, isUniqueError, str, type AppEnv, type Ctx } from '../lib';
import { latestMonth } from './b2b-calc';
import { date, isMonth, log, month, num, text, warehouseOnly } from './common';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

const YEAR = /^\d{4}$/;
const yearOf = (v: unknown) => (typeof v === 'string' && YEAR.test(v) ? v : fail(400, 'Year must be YYYY.'));
const idOf = (v: unknown, what: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(400, `${what} is not valid.`);
};
const qtyOf = (v: unknown, field = 'Quantity') => {
  const n = num(v, field, { min: -1e8, max: 1e8 });
  if (n != null && !Number.isInteger(n)) fail(400, `${field} must be a whole number.`);
  return n;
};
const salesOf = (v: unknown, field = 'Net sales') => {
  const n = num(v, field);
  return n == null ? null : Math.round(n * 10000) / 10000;
};
const activeOf = (v: unknown) => (typeof v === 'boolean' || v === 0 || v === 1 ? (v ? 1 : 0) : fail(400, 'Active must be true or false.'));

/** Old and new values of the fields that changed. */
const diff = (old: Record<string, unknown> | null, next: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(next).filter((k) => (old?.[k] ?? null) !== next[k]).map((k) => [k, { old: old?.[k] ?? null, new: next[k] }]));

// ---------- the year ----------

/** Everything the screen and the export need for one year (a few thousand small rows at most). */
r.get('/', async (c) => {
  const db = c.env.DB;
  const [yearsRes, latestRes] = await db.batch([
    db.prepare(
      `SELECT substr(month, 1, 4) AS y FROM wh_b2b_customer_months UNION SELECT substr(month, 1, 4) FROM wh_b2b_product_months
       UNION SELECT year FROM wh_b2b_lines ORDER BY 1`,
    ),
    db.prepare('SELECT MAX(month) AS month FROM (SELECT month FROM wh_b2b_customer_months UNION ALL SELECT month FROM wh_b2b_product_months)'),
  ]);
  const years = (yearsRes.results as { y: string }[]).map((x) => x.y);
  const q = c.req.query('year');
  const year = q ? yearOf(q) : (years[years.length - 1] ?? String(new Date().getUTCFullYear()));
  const like = `${year}-%`;
  const [customers, products, cm, pm, lines, lm] = await db.batch([
    db.prepare('SELECT id, name, erp_name, active, sort_order FROM wh_b2b_customers ORDER BY sort_order, name'),
    db.prepare('SELECT id, name, erp_name, category, active, sort_order FROM wh_b2b_products ORDER BY sort_order, name'),
    db.prepare('SELECT customer_id AS id, month, qty, net_sales, note FROM wh_b2b_customer_months WHERE month LIKE ? ORDER BY month').bind(like),
    db.prepare('SELECT product_id AS id, month, qty, net_sales, note FROM wh_b2b_product_months WHERE month LIKE ? ORDER BY month').bind(like),
    db.prepare('SELECT id, customer_id, product_id, total_sales, sales_through FROM wh_b2b_lines WHERE year = ? ORDER BY id').bind(year),
    db.prepare('SELECT m.line_id, m.month, m.qty FROM wh_b2b_line_months m JOIN wh_b2b_lines l ON l.id = m.line_id WHERE l.year = ?').bind(year),
  ]);
  return c.json({
    year,
    years,
    latest: (latestRes.results[0] as { month: string | null } | undefined)?.month ?? null,
    latest_in_year: latestMonth([...(cm.results as { month: string }[]), ...(pm.results as { month: string }[])]),
    customers: customers.results,
    products: products.results,
    customer_months: cm.results,
    product_months: pm.results,
    lines: lines.results,
    line_months: lm.results,
  });
});

// ---------- customers and products ----------

type Kind = 'customer' | 'product';
const TABLE: Record<Kind, string> = { customer: 'wh_b2b_customers', product: 'wh_b2b_products' };
const LABEL: Record<Kind, string> = { customer: 'B2B customer', product: 'B2B product' };

function master(kind: Kind, b: Record<string, unknown>, cur?: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (!cur || 'name' in b) out.name = str(b.name, 'Name', 200).replace(/\s+/g, ' ');
  if (!cur || 'erp_name' in b) {
    const erp = text(b.erp_name, 300).replace(/\s+/g, ' ');
    out.erp_name = erp || (out.name ?? cur?.name);
  }
  if (kind === 'product' && (!cur || 'category' in b)) out.category = text(b.category, 100).replace(/\s+/g, ' ');
  if (cur && 'active' in b) out.active = activeOf(b.active);
  return out;
}

async function addMaster(c: Ctx, kind: Kind) {
  const v = master(kind, await body(c));
  const cols = Object.keys(v);
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO ${TABLE[kind]} (${cols.join(', ')}, sort_order) VALUES (${cols.map(() => '?').join(', ')},
       (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM ${TABLE[kind]})) RETURNING *`,
    )
      .bind(...cols.map((k) => v[k]))
      .first<{ id: number }>();
    await log(c, 'create', LABEL[kind], row!.id, v);
    return c.json({ [kind]: row }, 201);
  } catch (e) {
    if (isUniqueError(e)) return fail(409, `A ${kind} with this name or ERP name already exists.`);
    throw e;
  }
}

async function editMaster(c: Ctx, kind: Kind) {
  const id = idOf(c.req.param('id'), `The ${kind}`);
  const cur = await c.env.DB.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  if (!cur) return fail(404, `That ${kind} was not found.`);
  const v = master(kind, await body(c), cur);
  const cols = Object.keys(v);
  if (!cols.length) return fail(400, 'Nothing to save.');
  try {
    const row = await c.env.DB.prepare(`UPDATE ${TABLE[kind]} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ? RETURNING *`)
      .bind(...cols.map((k) => v[k]), id)
      .first();
    await log(c, 'update', LABEL[kind], id, { name: cur.name, changes: diff(cur, v) });
    return c.json({ [kind]: row });
  } catch (e) {
    if (isUniqueError(e)) return fail(409, `A ${kind} with this name or ERP name already exists.`);
    throw e;
  }
}

r.post('/customers', (c) => addMaster(c, 'customer'));
r.patch('/customers/:id', (c) => editMaster(c, 'customer'));
r.post('/products', (c) => addMaster(c, 'product'));
r.patch('/products/:id', (c) => editMaster(c, 'product'));

// ---------- monthly figures ('B2B' sheet) ----------

const MONTHS_TABLE: Record<Kind, { table: string; key: string }> = {
  customer: { table: 'wh_b2b_customer_months', key: 'customer_id' },
  product: { table: 'wh_b2b_product_months', key: 'product_id' },
};

/** Save a customer's or product's month: qty, net sales and note. All blank removes the month. */
async function putMonth(c: Ctx, kind: Kind) {
  const id = idOf(c.req.param('id'), `The ${kind}`);
  const m = month(c.req.param('month'));
  const b = await body(c);
  const v = { qty: qtyOf(b.qty), net_sales: salesOf(b.net_sales), note: text(b.note) };
  const owner = await c.env.DB.prepare(`SELECT name FROM ${TABLE[kind]} WHERE id = ?`).bind(id).first<{ name: string }>();
  if (!owner) return fail(404, `That ${kind} was not found.`);
  const { table, key } = MONTHS_TABLE[kind];
  const old = await c.env.DB.prepare(`SELECT qty, net_sales, note FROM ${table} WHERE ${key} = ? AND month = ?`).bind(id, m).first<Record<string, unknown>>();
  const empty = v.qty == null && v.net_sales == null && !v.note;
  if (empty) {
    if (!old) return c.json({ month: null });
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE ${key} = ? AND month = ?`).bind(id, m).run();
    await log(c, 'delete', `${LABEL[kind]} month`, id, { [kind]: owner.name, month: m, old });
    return c.json({ month: null });
  }
  const row = await c.env.DB.prepare(
    `INSERT INTO ${table} (${key}, month, qty, net_sales, note, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(${key}, month) DO UPDATE SET qty = excluded.qty, net_sales = excluded.net_sales, note = excluded.note,
       updated_by = excluded.updated_by, updated_at = datetime('now')
     RETURNING ${key} AS id, month, qty, net_sales, note`,
  )
    .bind(id, m, v.qty, v.net_sales, v.note, c.get('user').id)
    .first();
  await log(c, old ? 'update' : 'create', `${LABEL[kind]} month`, id, { [kind]: owner.name, month: m, changes: diff(old, v) });
  return c.json({ month: row });
}

r.put('/customers/:id/months/:month', (c) => putMonth(c, 'customer'));
r.put('/products/:id/months/:month', (c) => putMonth(c, 'product'));

// ---------- customer x product lines ('B2B Sales' sheet) ----------

const lineInfo = (c: Ctx, id: number) =>
  c.env.DB.prepare(
    `SELECT l.*, cu.name AS customer, p.name AS product FROM wh_b2b_lines l
     JOIN wh_b2b_customers cu ON cu.id = l.customer_id JOIN wh_b2b_products p ON p.id = l.product_id WHERE l.id = ?`,
  )
    .bind(id)
    .first<Record<string, unknown> & { year: string; customer: string; product: string }>();

function lineSales(b: Record<string, unknown>, year: string) {
  const out: Record<string, unknown> = {};
  if ('total_sales' in b) out.total_sales = salesOf(b.total_sales, 'Total net sales');
  if ('sales_through' in b) {
    out.sales_through = b.sales_through === '' || b.sales_through == null ? null : date(b.sales_through, 'Sales up to');
    if (out.sales_through && (out.sales_through as string).slice(0, 4) !== year) fail(400, `Sales up to must be a date in ${year}.`);
  }
  return out;
}

r.post('/lines', async (c) => {
  const b = await body(c);
  const year = yearOf(b.year);
  const customer_id = idOf(b.customer_id, 'The customer');
  const product_id = idOf(b.product_id, 'The product');
  const v = { total_sales: null, sales_through: null, ...lineSales(b, year) };
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO wh_b2b_lines (year, customer_id, product_id, total_sales, sales_through, updated_by)
       SELECT ?, cu.id, p.id, ?, ?, ? FROM wh_b2b_customers cu, wh_b2b_products p WHERE cu.id = ? AND p.id = ? RETURNING id`,
    )
      .bind(year, v.total_sales, v.sales_through, c.get('user').id, customer_id, product_id)
      .first<{ id: number }>();
    if (!row) return fail(404, 'That customer or product was not found.');
    const info = await lineInfo(c, row.id);
    await log(c, 'create', 'B2B line', row.id, { year, customer: info?.customer, product: info?.product, ...v });
    return c.json({ line: { id: row.id, customer_id, product_id, ...v } }, 201);
  } catch (e) {
    if (isUniqueError(e)) return fail(409, `This customer already has a line for that product in ${year}.`);
    throw e;
  }
});

r.patch('/lines/:id', async (c) => {
  const id = idOf(c.req.param('id'), 'The line');
  const cur = await lineInfo(c, id);
  if (!cur) return fail(404, 'That line was not found.');
  const v = lineSales(await body(c), cur.year);
  const cols = Object.keys(v);
  if (!cols.length) return fail(400, 'Nothing to save.');
  await c.env.DB.prepare(`UPDATE wh_b2b_lines SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(...cols.map((k) => v[k]), c.get('user').id, id)
    .run();
  await log(c, 'update', 'B2B line', id, { year: cur.year, customer: cur.customer, product: cur.product, changes: diff(cur, v) });
  return c.json({ ok: true });
});

r.delete('/lines/:id', async (c) => {
  const id = idOf(c.req.param('id'), 'The line');
  const cur = await lineInfo(c, id);
  if (!cur) return fail(404, 'That line was not found.');
  const { results } = await c.env.DB.prepare('SELECT month, qty FROM wh_b2b_line_months WHERE line_id = ? ORDER BY month').bind(id).all();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM wh_b2b_line_months WHERE line_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM wh_b2b_lines WHERE id = ?').bind(id),
  ]);
  await log(c, 'delete', 'B2B line', id, {
    year: cur.year,
    customer: cur.customer,
    product: cur.product,
    total_sales: cur.total_sales,
    sales_through: cur.sales_through,
    months: results,
  });
  return c.json({ ok: true });
});

/** A line's quantity for one month of its year. Blank removes the month. */
r.put('/lines/:id/months/:month', async (c) => {
  const id = idOf(c.req.param('id'), 'The line');
  const m = c.req.param('month');
  if (!isMonth(m)) return fail(400, 'Month must be YYYY-MM.');
  const cur = await lineInfo(c, id);
  if (!cur) return fail(404, 'That line was not found.');
  if (m.slice(0, 4) !== cur.year) return fail(400, `This line is for ${cur.year}.`);
  const qty = qtyOf((await body(c)).qty);
  const old = await c.env.DB.prepare('SELECT qty FROM wh_b2b_line_months WHERE line_id = ? AND month = ?').bind(id, m).first<{ qty: number }>();
  const what = { year: cur.year, customer: cur.customer, product: cur.product, month: m };
  if (qty == null) {
    if (!old) return c.json({ ok: true });
    await c.env.DB.prepare('DELETE FROM wh_b2b_line_months WHERE line_id = ? AND month = ?').bind(id, m).run();
    await log(c, 'delete', 'B2B line month', id, { ...what, old: old.qty });
    return c.json({ ok: true });
  }
  await c.env.DB.prepare(
    `INSERT INTO wh_b2b_line_months (line_id, month, qty, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(line_id, month) DO UPDATE SET qty = excluded.qty, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  )
    .bind(id, m, qty, c.get('user').id)
    .run();
  await log(c, old ? 'update' : 'create', 'B2B line month', id, { ...what, changes: { qty: { old: old?.qty ?? null, new: qty } } });
  return c.json({ ok: true });
});

export default r;
