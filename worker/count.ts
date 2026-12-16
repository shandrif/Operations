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
/** A whole number from 0 to a million, typed as a number or as digits. */
export const whole = (v: unknown, field: string) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) fail(400, `${field} must be a whole number from 0 to 1,000,000.`);
  return n;
};

r.get('/:token', async (c) => {
  const dept = await linkDept(c);
  const today = riyadhDate(new Date());
  const [warehouses, mugs, counts, shipments] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, name, region, counts_mugs, ships FROM wh_warehouses WHERE counts_mugs = 1 OR ships = 1 ORDER BY sort_order, id'),
    c.env.DB.prepare('SELECT id, category, name FROM wh_mugs WHERE active = 1 ORDER BY sort_order, id'),
    // The last two counts of each active mug, so the form can start from the count before the chosen day.
    c.env.DB.prepare(
      `SELECT c.mug_id, c.warehouse_id, c.date, c.quantity FROM (${latestCountsSql(2)}) c JOIN wh_mugs m ON m.id = c.mug_id WHERE m.active = 1`,
    ),
    // Today's and yesterday's shipments, to show what was already entered.
    c.env.DB.prepare('SELECT warehouse_id, date, orders, on_time, emergency, reason FROM wh_shipments WHERE date >= ?').bind(addDays(today, -1)),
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
  const { results } = await c.env.DB.prepare('SELECT id, name FROM wh_mugs WHERE active = 1').all<{ id: number; name: string }>();
  const active = new Map(results.map((m) => [m.id, m.name]));
  if (b.counts!.length > active.size) fail(400, 'Too many counts. Reload the page and count again.');
  const counts = new Map<number, number>();
  for (const x of b.counts!) {
    const mug = Number(x?.mug_id);
    if (!active.has(mug)) fail(400, 'A mug in the list was removed. Reload the page and count again.');
    if (counts.has(mug)) fail(400, 'A mug is in the list twice. Reload the page and count again.');
    counts.set(mug, whole(x.quantity, 'Each count'));
  }
  // What was there before, so the activity log shows every number that changed.
  const before = new Map(
    (
      await c.env.DB.prepare('SELECT mug_id, quantity FROM wh_mug_counts WHERE warehouse_id = ? AND date = ?').bind(wh.id, d).all<{ mug_id: number; quantity: number }>()
    ).results.map((x) => [x.mug_id, x.quantity]),
  );
  await c.env.DB.batch(
    [...counts].map(([mug, q]) =>
      c.env.DB.prepare(
        `INSERT INTO wh_mug_counts (mug_id, warehouse_id, date, quantity, counted_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(mug_id, warehouse_id, date) DO UPDATE SET quantity = excluded.quantity, counted_by = excluded.counted_by, updated_at = datetime('now')`,
      ).bind(mug, wh.id, d, q, by),
    ),
  );
  const changes = [...counts]
    .filter(([mug, q]) => before.get(mug) !== q)
    .map(([mug, q]) => ({ mug: active.get(mug), from: before.get(mug) ?? null, to: q }));
  await audit(c, 'update', 'mug count', wh.id, dept.id, { by, warehouse: wh.name, date: d, mugs: counts.size, changes, via: 'count link' });
  return c.json({ ok: true, saved: counts.size });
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
  if (emergency > orders) fail(400, 'Emergency shipments cannot be more than total orders.');
  const reason = text(b.reason);
  const before = await c.env.DB.prepare('SELECT orders, on_time, emergency, reason, entered_by FROM wh_shipments WHERE warehouse_id = ? AND date = ?')
    .bind(wh.id, d)
    .first();
  await c.env.DB.prepare(
    `INSERT INTO wh_shipments (warehouse_id, date, orders, on_time, emergency, reason, entered_by) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(warehouse_id, date) DO UPDATE SET orders = excluded.orders, on_time = excluded.on_time, emergency = excluded.emergency,
       reason = excluded.reason, entered_by = excluded.entered_by, updated_at = datetime('now')`,
  )
    .bind(wh.id, d, orders, onTime, emergency, reason, by)
    .run();
  await audit(c, 'update', 'shipments', wh.id, dept.id, { by, warehouse: wh.name, date: d, orders, on_time: onTime, emergency, reason, before, via: 'count link' });
  return c.json({ ok: true });
});

export default r;
