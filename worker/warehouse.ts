// Warehouse department: mug stock and shipments. The warehouse team enters them through a shared count link
// (see count.ts); the manager and admin see them here, manage the mug list and the link, and enter On Time Ordering.
import { Hono, type Next } from 'hono';
import { audit, body, fail, requireAuth, str, type AppEnv, type Ctx } from './lib';
import { addDays } from './roastery-calc';

const r = new Hono<AppEnv>();

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v));
const date = (v: unknown, field = 'Date') => (isDate(v) ? v : fail(400, `${field} must be YYYY-MM-DD.`));
export const CATEGORIES = ['hot', 'cold', 'stanley'];
export const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Latest two counts per mug and warehouse: the current level and the one before. */
export const latestCountsSql = (limit: number) =>
  `SELECT mug_id, warehouse_id, date, quantity, counted_by FROM (
     SELECT *, ROW_NUMBER() OVER (PARTITION BY mug_id, warehouse_id ORDER BY date DESC) AS n FROM wh_mug_counts
   ) WHERE n <= ${limit} ORDER BY mug_id, warehouse_id, date DESC`;

/** A new random link token: 32 bytes, URL-safe. */
export function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Admin, or the manager of the Warehouse department.
r.use('*', requireAuth, async (c: Ctx, next: Next) => {
  const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'warehouse'").first<{ id: number }>();
  const u = c.get('user');
  if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
  c.set('deptId', dept.id);
  await next();
});

const log = (c: Ctx, action: string, entity: string, id: number | null, details?: unknown) =>
  audit(c, action, entity, id, c.get('deptId'), details);

// ---------- mugs ----------

r.get('/mugs', async (c) => {
  const [warehouses, mugs, counts] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM wh_warehouses ORDER BY sort_order, id'),
    c.env.DB.prepare('SELECT * FROM wh_mugs ORDER BY sort_order, id'),
    c.env.DB.prepare(latestCountsSql(2)),
  ]);
  return c.json({ warehouses: warehouses.results, mugs: mugs.results, counts: counts.results });
});

/** Every count in a date range, for the history export. */
r.get('/mugs/counts', async (c) => {
  const from = date(c.req.query('from'), 'From');
  const to = date(c.req.query('to'), 'To');
  const { results } = await c.env.DB.prepare('SELECT * FROM wh_mug_counts WHERE date BETWEEN ? AND ? ORDER BY date, warehouse_id, mug_id')
    .bind(from, to)
    .all();
  return c.json({ counts: results });
});

r.post('/mugs', async (c) => {
  const b = await body(c);
  const name = str(b.name, 'Name', 120);
  const category = String(b.category);
  if (!CATEGORIES.includes(category)) fail(400, 'Choose Hot, Cold or Stanley.');
  try {
    const m = await c.env.DB.prepare(
      `INSERT INTO wh_mugs (category, name, sort_order)
       VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wh_mugs WHERE category = ?)) RETURNING *`,
    )
      .bind(category, name, category)
      .first<{ id: number }>();
    await log(c, 'create', 'mug', m!.id, { name, category });
    return c.json({ mug: m }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A mug with this name already exists.');
    throw e;
  }
});

r.patch('/mugs/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_mugs WHERE id = ?').bind(id).first<any>();
  if (!cur) return fail(404, 'Mug not found.');
  const b = await body(c);
  const name = b.name !== undefined ? str(b.name, 'Name', 120) : cur.name;
  const category = b.category !== undefined ? String(b.category) : cur.category;
  if (!CATEGORIES.includes(category)) fail(400, 'Choose Hot, Cold or Stanley.');
  const active = b.active !== undefined ? (b.active ? 1 : 0) : cur.active;
  try {
    const m = await c.env.DB.prepare('UPDATE wh_mugs SET name = ?, category = ?, active = ? WHERE id = ? RETURNING *')
      .bind(name, category, active, id)
      .first();
    const action = active === cur.active ? 'update' : active ? 'restore' : 'remove';
    await log(c, action, 'mug', id, { name, category, active: !!active });
    return c.json({ mug: m });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A mug with this name already exists.');
    throw e;
  }
});

// ---------- shipments ----------

r.get('/shipments', async (c) => {
  const from = date(c.req.query('from'), 'From');
  const to = date(c.req.query('to'), 'To');
  const [warehouses, shipments] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM wh_warehouses WHERE ships = 1 ORDER BY sort_order, id'),
    c.env.DB.prepare('SELECT * FROM wh_shipments WHERE date BETWEEN ? AND ? ORDER BY date, warehouse_id').bind(from, to),
  ]);
  return c.json({ warehouses: warehouses.results, shipments: shipments.results });
});

// ---------- On Time Ordering ----------

r.get('/ordering', async (c) => {
  const from = date(c.req.query('from'), 'From');
  const to = date(c.req.query('to'), 'To');
  const { results } = await c.env.DB.prepare('SELECT date, order_time, remarks FROM wh_ordering WHERE date BETWEEN ? AND ? ORDER BY date')
    .bind(from, to)
    .all();
  return c.json({ ordering: results });
});

r.put('/ordering/:date', async (c) => {
  const d = date(c.req.param('date'));
  const b = await body(c);
  const time = b.order_time === null || b.order_time === '' ? null : String(b.order_time);
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(400, 'Order time must be HH:MM.');
  const remarks = text(b.remarks);
  await c.env.DB.prepare(
    `INSERT INTO wh_ordering (date, order_time, remarks, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET order_time = excluded.order_time, remarks = excluded.remarks,
       updated_by = excluded.updated_by, updated_at = datetime('now')`,
  )
    .bind(d, time, remarks, c.get('user').id)
    .run();
  await log(c, 'update', 'on time ordering', null, { date: d, delivery: addDays(d, 1), order_time: time, remarks });
  return c.json({ ok: true });
});

// ---------- the shared count link ----------

r.get('/link', async (c) => {
  const l = await c.env.DB.prepare('SELECT token, created_at FROM count_links WHERE department_id = ?').bind(c.get('deptId')).first();
  return c.json({ link: l ?? null });
});

/** Create the link, or replace it: the old link stops working at once. */
r.post('/link', async (c) => {
  const old = await c.env.DB.prepare('SELECT token FROM count_links WHERE department_id = ?').bind(c.get('deptId')).first();
  const l = await c.env.DB.prepare(
    `INSERT INTO count_links (department_id, token) VALUES (?, ?)
     ON CONFLICT(department_id) DO UPDATE SET token = excluded.token, created_at = datetime('now') RETURNING token, created_at`,
  )
    .bind(c.get('deptId'), newToken())
    .first();
  await log(c, old ? 'replace' : 'create', 'count link', null);
  return c.json({ link: l });
});

export default r;
