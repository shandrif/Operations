// Warehouse stock & logistics: monthly sales, logistics and shipping cost, budgets, branches, closing stock value and
// purchases, plus the logistics contractor's invoice lines. Mounted at /api/warehouse/finance.
import { Hono } from 'hono';
import { body, fail, str, type AppEnv } from '../lib';
import { invoiceTotals, MONTH_FIELDS, prevMonth, type MonthField } from './finance-calc';
import { log, month, num, text, warehouseOnly } from './common';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

const LABELS: Record<MonthField, string> = {
  sales: 'Sales',
  logistics_cost: 'Logistics cost',
  ship_cost: 'Shipping cost',
  budget_old: 'Old budget',
  budget_new: 'Approved budget',
  closing_stock: 'Closing stock value',
  branches: 'Branches',
  purchases: 'Purchases',
};

function fieldValue(f: MonthField, v: unknown) {
  if (f === 'branches') {
    const n = num(v, LABELS[f], { min: 0, max: 100000 });
    if (n != null && !Number.isInteger(n)) fail(400, 'Branches must be a whole number.');
    return n;
  }
  return num(v, LABELS[f], { min: 0 });
}

const getMonth = (c: { env: AppEnv['Bindings'] }, m: string) =>
  c.env.DB.prepare('SELECT * FROM wh_finance_months WHERE month = ?').bind(m).first<Record<string, unknown>>();

// ---------- months ----------

/** Every month (a few dozen rows), and the months that have invoice lines with their totals. */
r.get('/months', async (c) => {
  const [months, lines] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${['month', ...MONTH_FIELDS, 'note', 'updated_at'].join(', ')} FROM wh_finance_months ORDER BY month`),
    c.env.DB.prepare('SELECT month, COUNT(*) AS lines FROM wh_logistics_lines GROUP BY month ORDER BY month'),
  ]);
  return c.json({ months: months.results, line_months: lines.results });
});

/** Save one or more inputs of a month (the screen sends one at a time as they change). */
r.put('/months/:month', async (c) => {
  const m = month(c.req.param('month'));
  const b = await body(c);
  const set: Record<string, unknown> = {};
  for (const f of MONTH_FIELDS) if (f in b) set[f] = fieldValue(f, b[f]);
  if ('note' in b) set.note = text(b.note);
  const cols = Object.keys(set);
  if (!cols.length) return fail(400, 'Nothing to save.');
  const old = await getMonth(c, m);
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_finance_months (month, ${cols.join(', ')}, updated_by) VALUES (?, ${cols.map(() => '?').join(', ')}, ?)
     ON CONFLICT(month) DO UPDATE SET ${cols.map((k) => `${k} = excluded.${k}`).join(', ')},
       updated_by = excluded.updated_by, updated_at = datetime('now') RETURNING *`,
  )
    .bind(m, ...cols.map((k) => set[k]), c.get('user').id)
    .first();
  const changes = Object.fromEntries(cols.map((k) => [k, { old: old?.[k] ?? null, new: set[k] }]));
  await log(c, old ? 'update' : 'create', 'stock and logistics month', null, { month: m, changes });
  return c.json({ month: row });
});

/** 'Use as logistics cost': the month's logistics cost becomes its invoice total excl. VAT. */
r.post('/months/:month/use-invoice', async (c) => {
  const m = month(c.req.param('month'));
  const { results } = await c.env.DB.prepare('SELECT trips, unit_price FROM wh_logistics_lines WHERE month = ?').bind(m).all<{ trips: number; unit_price: number }>();
  if (!results.length) return fail(400, 'This month has no invoice lines yet.');
  const total = invoiceTotals(results).ex_vat;
  const old = await getMonth(c, m);
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_finance_months (month, logistics_cost, updated_by) VALUES (?, ?, ?)
     ON CONFLICT(month) DO UPDATE SET logistics_cost = excluded.logistics_cost, updated_by = excluded.updated_by,
       updated_at = datetime('now') RETURNING *`,
  )
    .bind(m, total, c.get('user').id)
    .first();
  await log(c, old ? 'update' : 'create', 'stock and logistics month', null, {
    month: m,
    from: 'invoice lines',
    changes: { logistics_cost: { old: old?.logistics_cost ?? null, new: total } },
  });
  return c.json({ month: row });
});

// ---------- invoice lines ----------

r.get('/lines', async (c) => {
  const m = month(c.req.query('month'));
  const { results } = await c.env.DB.prepare('SELECT * FROM wh_logistics_lines WHERE month = ? ORDER BY line_no, id').bind(m).all();
  return c.json({ lines: results });
});

function lineFields(b: Record<string, unknown>) {
  const description = str(b.description, 'Description', 300).replace(/\s+/g, ' ');
  const branches = num(b.branches, 'Branches', { min: 0, max: 100000 });
  if (branches != null && !Number.isInteger(branches)) fail(400, 'Branches must be a whole number.');
  const trips = num(b.trips, 'Trucks / trips', { min: 0, max: 100000 });
  if (trips == null) fail(400, 'Trucks / trips is required.');
  const unit_price = num(b.unit_price, 'Price per truck', { min: 0 });
  if (unit_price == null) fail(400, 'Price per truck is required.');
  return { description, branches, trips: trips as number, unit_price: unit_price as number };
}

r.post('/lines', async (c) => {
  const b = await body(c);
  const m = month(b.month);
  const l = lineFields(b);
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_logistics_lines (month, line_no, description, branches, trips, unit_price, updated_by)
     VALUES (?, (SELECT COALESCE(MAX(line_no), 0) + 1 FROM wh_logistics_lines WHERE month = ?), ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(m, m, l.description, l.branches, l.trips, l.unit_price, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'logistics invoice line', row!.id, { month: m, ...l });
  return c.json({ line: row }, 201);
});

/** Start a month from the month before's lines, since the routes repeat. */
r.post('/lines/copy', async (c) => {
  const b = await body(c);
  const m = month(b.month);
  const from = prevMonth(m);
  const [has, src] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM wh_logistics_lines WHERE month = ?').bind(m),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM wh_logistics_lines WHERE month = ?').bind(from),
  ]);
  if ((has.results[0] as { n: number }).n) return fail(409, 'This month already has invoice lines.');
  const n = (src.results[0] as { n: number }).n;
  if (!n) return fail(400, 'The month before has no invoice lines to copy.');
  await c.env.DB.prepare(
    `INSERT INTO wh_logistics_lines (month, line_no, description, branches, trips, unit_price, updated_by)
     SELECT ?, line_no, description, branches, trips, unit_price, ? FROM wh_logistics_lines WHERE month = ? ORDER BY line_no, id`,
  )
    .bind(m, c.get('user').id, from)
    .run();
  await log(c, 'create', 'logistics invoice line', null, { month: m, copied_from: from, lines: n });
  return c.json({ copied: n }, 201);
});

r.patch('/lines/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_logistics_lines WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!cur) return fail(404, 'Invoice line not found.');
  const b = await body(c);
  const l = lineFields({ description: cur.description, branches: cur.branches, trips: cur.trips, unit_price: cur.unit_price, ...b });
  const row = await c.env.DB.prepare(
    `UPDATE wh_logistics_lines SET description = ?, branches = ?, trips = ?, unit_price = ?, updated_by = ?, updated_at = datetime('now')
     WHERE id = ? RETURNING *`,
  )
    .bind(l.description, l.branches, l.trips, l.unit_price, c.get('user').id, id)
    .first();
  const changes = Object.fromEntries(
    (Object.keys(l) as (keyof typeof l)[]).filter((k) => cur[k] !== l[k]).map((k) => [k, { old: cur[k], new: l[k] }]),
  );
  await log(c, 'update', 'logistics invoice line', id, { month: cur.month, line_no: cur.line_no, changes });
  return c.json({ line: row });
});

r.delete('/lines/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_logistics_lines WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!cur) return fail(404, 'Invoice line not found.');
  await c.env.DB.prepare('DELETE FROM wh_logistics_lines WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'logistics invoice line', id, {
    month: cur.month,
    line_no: cur.line_no,
    description: cur.description,
    branches: cur.branches,
    trips: cur.trips,
    unit_price: cur.unit_price,
  });
  return c.json({ ok: true });
});

export default r;
