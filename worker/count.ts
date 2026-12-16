// The shared count link: no sign-in. Whoever has the link picks their warehouse and enters today's mug count
// and shipments. Every save is written to the activity log with the name they typed.
import { Hono } from 'hono';
import { audit, body, fail, str, type AppEnv, type Ctx } from './lib';
import { riyadhDate } from './emails';
import { countDateOk } from './warehouse-calc';
import { addDays } from './roastery-calc';
import { isDate, latestCountsSql, text } from './warehouse';

const r = new Hono<AppEnv>();

/** The department the link belongs to; a replaced or unknown link gets a 404. */
async function linkDept(c: Ctx) {
  const d = await c.env.DB.prepare(
    `SELECT d.id, d.name FROM count_links l JOIN departments d ON d.id = l.department_id
     WHERE l.token = ? AND d.active = 1 AND d.slug = 'warehouse'`,
  )
    .bind(c.req.param('token'))
    .first<{ id: number; name: string }>();
  return d ?? fail(404, 'This link no longer works. Ask your manager for the new one.');
}

/** Today or yesterday in Riyadh, so a late count still lands on the right day but history stays closed. */
const countDate = (v: unknown) => {
  const today = riyadhDate(new Date());
  if (!isDate(v) || !countDateOk(v, today)) fail(400, 'Choose today or yesterday.');
  return v as string;
};
const counter = (v: unknown) => str(v, 'Your name', 60);
const whole = (v: unknown, field: string) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isInteger(n) || n < 0) fail(400, `${field} must be a whole number of 0 or more.`);
  return n;
};

r.get('/:token', async (c) => {
  const dept = await linkDept(c);
  const today = riyadhDate(new Date());
  const [warehouses, mugs, counts, shipments] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, name, region, counts_mugs, ships FROM wh_warehouses ORDER BY sort_order, id'),
    c.env.DB.prepare('SELECT id, category, name FROM wh_mugs WHERE active = 1 ORDER BY sort_order, id'),
    c.env.DB.prepare(latestCountsSql(1)),
    // Today's and yesterday's shipments, to show what was already entered.
    c.env.DB.prepare('SELECT * FROM wh_shipments WHERE date >= ?').bind(addDays(today, -1)),
  ]);
  return c.json({ department: dept.name, today, warehouses: warehouses.results, mugs: mugs.results, counts: counts.results, shipments: shipments.results });
});

r.put('/:token/mugs', async (c) => {
  const dept = await linkDept(c);
  const b = await body<{ warehouse_id?: unknown; date?: unknown; name?: unknown; counts?: { mug_id: unknown; quantity: unknown }[] }>(c);
  const d = countDate(b.date);
  const by = counter(b.name);
  const wh = await c.env.DB.prepare('SELECT id, name FROM wh_warehouses WHERE id = ? AND counts_mugs = 1').bind(Number(b.warehouse_id)).first<{ id: number; name: string }>();
  if (!wh) return fail(400, 'Choose your warehouse.');
  if (!Array.isArray(b.counts) || !b.counts.length) fail(400, 'Enter at least one count.');
  const { results } = await c.env.DB.prepare('SELECT id FROM wh_mugs WHERE active = 1').all<{ id: number }>();
  const active = new Set(results.map((m) => m.id));
  const stmts = b.counts!.map((x) => {
    const mug = Number(x.mug_id);
    if (!active.has(mug)) fail(400, 'A mug in the list was removed. Reload the page and count again.');
    return c.env.DB.prepare(
      `INSERT INTO wh_mug_counts (mug_id, warehouse_id, date, quantity, counted_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(mug_id, warehouse_id, date) DO UPDATE SET quantity = excluded.quantity, counted_by = excluded.counted_by, updated_at = datetime('now')`,
    ).bind(mug, wh.id, d, whole(x.quantity, 'Each count'), by);
  });
  await c.env.DB.batch(stmts);
  await audit(c, 'update', 'mug count', wh.id, dept.id, { by, warehouse: wh.name, date: d, mugs: stmts.length, via: 'count link' });
  return c.json({ ok: true, saved: stmts.length });
});

r.put('/:token/shipments', async (c) => {
  const dept = await linkDept(c);
  const b = await body(c);
  const d = countDate(b.date);
  const by = counter(b.name);
  const wh = await c.env.DB.prepare('SELECT id, name FROM wh_warehouses WHERE id = ? AND ships = 1').bind(Number(b.warehouse_id)).first<{ id: number; name: string }>();
  if (!wh) return fail(400, 'Choose your warehouse.');
  const orders = whole(b.orders, 'Total orders');
  const onTime = whole(b.on_time, 'Shipped on time');
  const emergency = whole(b.emergency, 'Emergency shipments');
  if (onTime > orders) fail(400, 'Shipped on time cannot be more than total orders.');
  const reason = text(b.reason);
  await c.env.DB.prepare(
    `INSERT INTO wh_shipments (warehouse_id, date, orders, on_time, emergency, reason, entered_by) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(warehouse_id, date) DO UPDATE SET orders = excluded.orders, on_time = excluded.on_time, emergency = excluded.emergency,
       reason = excluded.reason, entered_by = excluded.entered_by, updated_at = datetime('now')`,
  )
    .bind(wh.id, d, orders, onTime, emergency, reason, by)
    .run();
  await audit(c, 'update', 'shipments', wh.id, dept.id, { by, warehouse: wh.name, date: d, orders, on_time: onTime, emergency, reason, via: 'count link' });
  return c.json({ ok: true });
});

export default r;
