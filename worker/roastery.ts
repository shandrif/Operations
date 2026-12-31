import { Hono, type Next } from 'hono';
import { addDays, monthDays, weekStart } from './roastery-calc';
import { audit, body, fail, requireAuth, str, type AppEnv, type Ctx } from './lib';
import { staffMay } from './access';
import { checkLowStock } from './notify';
import { loadOverview } from './week-overview';
import { syncPackStock } from './pack-soh';
import { b2bWarehouse } from './b2b-warehouse';
import { cleanSections, type Section } from './factory-update';
import { MATURING_DAYS, toItemUnit } from './maturing';
import { LIMITS, RESULTS, sheetKey, uploadNew } from './samples';
import { dateTime } from './maintenance';
import { cellInput, MAX_COL, MAX_ROW, newMonth, parseAddr, readInput, tabName, type Cell, type SheetData } from './sheet';
import { setShift, shiftInput, type Shift } from './roast-sheet';


const r = new Hono<AppEnv>();

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown, field = 'Date') => {
  // Round-trip check, so impossible days like 2026-02-31 are refused too.
  if (typeof v !== 'string' || !DATE.test(v) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) fail(400, `${field} must be YYYY-MM-DD.`);
  return v as string;
};
const num = (v: unknown, field: string, { allowNull = true, min = 0 } = {}) => {
  if (v === null || v === undefined || v === '') {
    if (allowNull) return null;
    fail(400, `${field} is required.`);
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) fail(400, `${field} must be a number of at least ${min}.`);
  return n;
};
const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const UNITS = ['kg', 'pcs', 'L'];
const STATUSES = ['ordered', 'on_the_way', 'arrived', 'cancelled'];

// Admin, or the manager of the Roastery department. Its staff only reach their own tabs. Anyone else sees nothing.
r.use('*', requireAuth, async (c: Ctx, next: Next) => {
  const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'roastery'").first<{ id: number }>();
  const u = c.get('user');
  if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
  if (u.sections && !staffMay(JSON.parse(u.sections), c.req.method, c.req.path)) return fail(403, 'Your account does not include this.');
  c.set('deptId', dept.id);
  await next();
});

const log = (c: Ctx, action: string, entity: string, id: number | null, details?: unknown) =>
  audit(c, action, entity, id, c.get('deptId'), details);

// ---------- products ----------

// A product can be linked to the roasted stock item it fills, for the 14-day maturing count.
async function stockLink(c: Ctx, v: unknown, unit: string, kgPerUnit: number | null, current: number | null = null) {
  if (v === null || v === undefined || v === '') return null;
  const it = await c.env.DB.prepare(
    `SELECT i.id, i.name, i.active, g.unit FROM roastery_stock_items i JOIN roastery_stock_groups g ON g.id = i.group_id WHERE i.id = ? AND g.kind = 'roasted'`,
  )
    .bind(Number(v))
    .first<{ id: number; name: string; active: number; unit: string }>();
  if (!it) fail(400, 'Choose a roasted stock item.');
  // A removed item can stay linked (so the product can still be edited), but cannot be newly chosen.
  if (!it!.active && it!.id !== current) fail(400, `${it!.name} has been removed from stock. Choose another item.`);
  if (toItemUnit(1, { unit, kg_per_unit: kgPerUnit }, it!.unit) == null)
    fail(400, `${it!.name} is counted in ${it!.unit}, and this product's quantity cannot be turned into ${it!.unit}.`);
  return it!.id;
}

r.get('/products', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM roastery_products ORDER BY sort_order, id').all();
  return c.json({ products: results });
});

r.post('/products', async (c) => {
  const b = await body(c);
  const name = str(b.name, 'Name', 120);
  const code = str(b.code, 'Code', 40);
  const unit = String(b.unit);
  if (!UNITS.includes(unit)) fail(400, 'Unit must be kg, pcs or L.');
  const kg = num(b.kg_per_unit, 'Weight per unit');
  const stockItem = await stockLink(c, b.stock_item_id, unit, unit === 'kg' ? 1 : kg);
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM roastery_products').first<{ n: number }>();
  try {
    const p = await c.env.DB.prepare(
      'INSERT INTO roastery_products (code, old_code, name, unit, kg_per_unit, sort_order, stock_item_id, b2b) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
    )
      .bind(code, text(b.old_code, 40) || null, name, unit, unit === 'kg' ? 1 : kg, max!.n, stockItem, b.b2b ? 1 : 0)
      .first<{ id: number }>();
    await log(c, 'create', 'product', p!.id, { name, code, stock_item_id: stockItem, b2b: !!b.b2b });
    return c.json({ product: p }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A product with that code already exists.');
    throw e;
  }
});

r.patch('/products/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM roastery_products WHERE id = ?').bind(id).first<any>();
  if (!cur) return fail(404, 'Product not found.');
  const b = await body(c);
  const name = b.name !== undefined ? str(b.name, 'Name', 120) : cur.name;
  const unit = b.unit !== undefined ? String(b.unit) : cur.unit;
  if (!UNITS.includes(unit)) fail(400, 'Unit must be kg, pcs or L.');
  const kg = unit === 'kg' ? 1 : b.kg_per_unit !== undefined ? num(b.kg_per_unit, 'Weight per unit') : cur.kg_per_unit;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : cur.active;
  const stockItem = await stockLink(c, b.stock_item_id !== undefined ? b.stock_item_id : cur.stock_item_id, unit, kg, cur.stock_item_id);
  const b2b = b.b2b !== undefined ? (b.b2b ? 1 : 0) : cur.b2b;
  const p = await c.env.DB.prepare(
    'UPDATE roastery_products SET name = ?, unit = ?, kg_per_unit = ?, active = ?, stock_item_id = ?, b2b = ? WHERE id = ? RETURNING *',
  )
    .bind(name, unit, kg, active, stockItem, b2b, id)
    .first();
  await log(c, 'update', 'product', id, {
    before: { name: cur.name, unit: cur.unit, kg_per_unit: cur.kg_per_unit, active: !!cur.active, stock_item_id: cur.stock_item_id, b2b: !!cur.b2b },
    after: { name, unit, kg_per_unit: kg, active: !!active, stock_item_id: stockItem, b2b: !!b2b },
  });
  return c.json({ product: p });
});

// ---------- daily production ----------

r.get('/production', async (c) => {
  const month = c.req.query('month') ?? '';
  let days: string[] = [];
  try {
    days = monthDays(month);
  } catch {
    fail(400, 'Month must be YYYY-MM.');
  }
  const from = days[0];
  const to = days[days.length - 1];
  const [entries, dayInfo] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT date, product_id, quantity FROM roastery_production WHERE date BETWEEN ? AND ?').bind(from, to),
    c.env.DB.prepare('SELECT date, day_off, note FROM roastery_days WHERE date BETWEEN ? AND ?').bind(from, to),
  ]);
  return c.json({ month, days, entries: entries.results, day_info: dayInfo.results });
});

r.put('/production/:date', async (c) => {
  const d = date(c.req.param('date'));
  const b = await body<{ entries?: { product_id: unknown; quantity: unknown }[]; day_off?: boolean; note?: string }>(c);
  if (!Array.isArray(b.entries)) fail(400, 'Entries are required.');
  const user = c.get('user');
  const stmts: D1PreparedStatement[] = [c.env.DB.prepare('DELETE FROM roastery_production WHERE date = ?').bind(d)];
  let count = 0;
  for (const e of b.entries!) {
    const q = num(e.quantity, 'Quantity');
    if (!q) continue;
    count++;
    stmts.push(
      c.env.DB.prepare('INSERT INTO roastery_production (date, product_id, quantity, updated_by) VALUES (?, ?, ?, ?)').bind(
        d,
        Number(e.product_id),
        q,
        user.id,
      ),
    );
  }
  stmts.push(
    c.env.DB.prepare(
      'INSERT INTO roastery_days (date, day_off, note) VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET day_off = excluded.day_off, note = excluded.note',
    ).bind(d, b.day_off ? 1 : 0, text(b.note)),
  );
  try {
    await c.env.DB.batch(stmts);
  } catch (e) {
    if (String(e).includes('FOREIGN KEY')) fail(400, 'Unknown product.');
    throw e;
  }
  await log(c, 'update', 'production', null, { date: d, products: count, day_off: !!b.day_off });
  return c.json({ ok: true });
});

// ---------- stock on hand ----------

r.get('/stock', async (c) => {
  const [groups, items, levels] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM roastery_stock_groups ORDER BY kind, sort_order, id'),
    c.env.DB.prepare('SELECT * FROM roastery_stock_items ORDER BY group_id, sort_order, id'),
    // The latest two counts per item: the current level and the one before, to show the change.
    c.env.DB.prepare(
      `SELECT item_id, date, quantity FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY date DESC) AS n FROM roastery_stock_levels
       ) WHERE n <= 2 ORDER BY item_id, date DESC`,
    ),
  ]);
  return c.json({ groups: groups.results, items: items.results, levels: levels.results });
});

// Roasting still maturing: the last 14 days of production for products linked to a roasted stock item.
r.get('/maturing', async (c) => {
  const today = date(c.req.query('today') ?? new Date().toISOString().slice(0, 10), 'Today');
  // Production is needed back to the oldest last count of a linked item (it is added to that count), and at least
  // the last 14 days. A count older than a year is not followed further back.
  const LINKED = `SELECT pr.id FROM roastery_products pr JOIN roastery_stock_items i ON i.id = pr.stock_item_id WHERE i.active = 1`;
  const oldest = await c.env.DB.prepare(
    `SELECT MIN(last) AS d FROM (SELECT MAX(l.date) AS last FROM roastery_stock_levels l
       WHERE l.item_id IN (SELECT stock_item_id FROM roastery_products WHERE id IN (${LINKED})) GROUP BY l.item_id)`,
  ).first<{ d: string | null }>();
  const window = addDays(today, -(MATURING_DAYS - 1));
  const from = [oldest?.d ?? window, window, addDays(today, -366)].sort()[1];
  const [products, production, unlinked] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT id, name, unit, kg_per_unit, stock_item_id FROM roastery_products WHERE id IN (${LINKED})`),
    c.env.DB.prepare(`SELECT date, product_id, quantity FROM roastery_production WHERE product_id IN (${LINKED}) AND date BETWEEN ? AND ? ORDER BY date`).bind(from, today),
    // Products roasted in the last 14 days but not linked to a stock item in use: their roasting is missing.
    c.env.DB.prepare(
      `SELECT DISTINCT pr.name FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id
       WHERE pr.id NOT IN (${LINKED}) AND pr.unit <> 'L' AND p.quantity > 0 AND p.date BETWEEN ? AND ? ORDER BY pr.name`,
    ).bind(window, today),
  ]);
  return c.json({ today, days: MATURING_DAYS, products: products.results, production: production.results, unlinked: unlinked.results.map((x: any) => x.name) });
});

r.put('/stock', async (c) => {
  const b = await body<{ date?: string; levels?: { item_id: unknown; quantity: unknown }[] }>(c);
  const d = date(b.date);
  if (!Array.isArray(b.levels) || !b.levels.length) fail(400, 'Enter at least one quantity.');
  const user = c.get('user');
  const stmts = b.levels!.map((l) => {
    const q = num(l.quantity, 'Quantity', { allowNull: false });
    return c.env.DB.prepare(
      `INSERT INTO roastery_stock_levels (item_id, date, quantity, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(item_id, date) DO UPDATE SET quantity = excluded.quantity, updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).bind(Number(l.item_id), d, q, user.id);
  });
  try {
    await c.env.DB.batch(stmts);
  } catch (e) {
    if (String(e).includes('FOREIGN KEY')) fail(400, 'Unknown stock item.');
    throw e;
  }
  await log(c, 'update', 'stock', null, { date: d, items: stmts.length });
  // Low-stock emails go out after the response, so saving the count stays fast.
  c.executionCtx.waitUntil(checkLowStock(c.env, d, user.id).catch((e) => console.error('low stock check failed', e)));
  return c.json({ ok: true });
});

r.patch('/stock/groups/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM roastery_stock_groups WHERE id = ?').bind(id).first<any>();
  if (!cur) return fail(404, 'Group not found.');
  const b = await body(c);
  const name = b.name !== undefined ? str(b.name, 'Name', 80) : cur.name;
  const target = b.monthly_target !== undefined ? num(b.monthly_target, 'Monthly target') : cur.monthly_target;
  const g = await c.env.DB.prepare('UPDATE roastery_stock_groups SET name = ?, monthly_target = ? WHERE id = ? RETURNING *')
    .bind(name, target, id)
    .first();
  await log(c, 'update', 'stock group', id, { name, monthly_target: target });
  return c.json({ group: g });
});

r.post('/stock/items', async (c) => {
  const b = await body(c);
  const groupId = Number(b.group_id);
  const name = str(b.name, 'Name', 120);
  const g = await c.env.DB.prepare('SELECT id FROM roastery_stock_groups WHERE id = ?').bind(groupId).first();
  if (!g) fail(400, 'Choose a group.');
  try {
    const it = await c.env.DB.prepare(
      `INSERT INTO roastery_stock_items (group_id, name, note, sort_order)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM roastery_stock_items WHERE group_id = ?)) RETURNING *`,
    )
      .bind(groupId, name, text(b.note), groupId)
      .first<{ id: number }>();
    await log(c, 'create', 'stock item', it!.id, { name });
    return c.json({ item: it }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'That group already has an item with this name.');
    throw e;
  }
});

r.patch('/stock/items/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM roastery_stock_items WHERE id = ?').bind(id).first<any>();
  if (!cur) return fail(404, 'Item not found.');
  const b = await body(c);
  const name = b.name !== undefined ? str(b.name, 'Name', 120) : cur.name;
  const note = b.note !== undefined ? text(b.note) : cur.note;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : cur.active;
  const it = await c.env.DB.prepare('UPDATE roastery_stock_items SET name = ?, note = ?, active = ? WHERE id = ? RETURNING *')
    .bind(name, note, active, id)
    .first();
  // Removing or putting back a lot reads as its own action in the activity log.
  const action = active === cur.active ? 'update' : active ? 'restore' : 'remove';
  await log(c, action, 'stock item', id, { name, note, active: !!active });
  return c.json({ item: it });
});

// ---------- green bean orders ----------

r.get('/orders', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT o.*, g.name AS group_name FROM roastery_orders o LEFT JOIN roastery_stock_groups g ON g.id = o.group_id
     ORDER BY CASE o.status WHEN 'arrived' THEN 1 WHEN 'cancelled' THEN 2 ELSE 0 END, o.eta IS NULL, o.eta, o.id DESC`,
  ).all();
  return c.json({ orders: results });
});

function orderFields(b: Record<string, unknown>, cur?: any) {
  const pick = <T>(k: string, f: (v: unknown) => T, d: T) => (b[k] !== undefined ? f(b[k]) : cur ? cur[k] : d);
  const status = pick('status', (v) => String(v), 'ordered');
  if (!STATUSES.includes(status)) fail(400, 'Unknown status.');
  return {
    description: pick('description', (v) => str(v, 'Description', 200), ''),
    supplier: pick('supplier', (v) => text(v, 120), ''),
    containers: pick('containers', (v) => num(v, 'Containers'), null),
    eta: pick('eta', (v) => (v ? date(v, 'ETA') : null), null),
    group_id: pick('group_id', (v) => (v ? Number(v) : null), null),
    note: pick('note', (v) => text(v), ''),
    status,
  };
}

r.post('/orders', async (c) => {
  const f = orderFields(await body(c));
  const o = await c.env.DB.prepare(
    `INSERT INTO roastery_orders (group_id, description, supplier, containers, eta, status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(f.group_id, f.description, f.supplier, f.containers, f.eta, f.status, f.note)
    .first<{ id: number }>();
  await log(c, 'create', 'order', o!.id, { name: f.description });
  return c.json({ order: o }, 201);
});

r.patch('/orders/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM roastery_orders WHERE id = ?').bind(id).first();
  if (!cur) return fail(404, 'Order not found.');
  const f = orderFields(await body(c), cur);
  const o = await c.env.DB.prepare(
    `UPDATE roastery_orders SET group_id = ?, description = ?, supplier = ?, containers = ?, eta = ?, status = ?, note = ?,
     updated_at = datetime('now') WHERE id = ? RETURNING *`,
  )
    .bind(f.group_id, f.description, f.supplier, f.containers, f.eta, f.status, f.note, id)
    .first();
  await log(c, 'update', 'order', id, { name: f.description, status: f.status });
  return c.json({ order: o });
});

// ---------- weekly report ----------

// Sunday that starts the week (Sunday to Saturday), in SQL, so output can be grouped by week.
const WEEK_OF = (col: string) => `date(${col}, '-' || strftime('%w', ${col}) || ' days')`;

async function weeks(c: Ctx, from: string, to: string) {
  const [typed, output] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM roastery_weeks WHERE week_start BETWEEN ? AND ?').bind(from, to),
    c.env.DB.prepare(
      `SELECT ${WEEK_OF('p.date')} AS week_start, SUM(p.quantity * COALESCE(pr.kg_per_unit, 0)) / 1000.0 AS output_tons
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id
       WHERE p.date BETWEEN ? AND ? GROUP BY 1`,
    ).bind(from, addDays(to, 6)),
  ]);
  const byWeek = new Map<string, any>();
  for (let w = from; w <= to; w = addDays(w, 7)) byWeek.set(w, { week_start: w, output_tons: 0 });
  for (const o of output.results as any[]) if (byWeek.has(o.week_start)) byWeek.get(o.week_start).output_tons = o.output_tons;
  for (const t of typed.results as any[]) Object.assign(byWeek.get(t.week_start) ?? {}, t);
  return [...byWeek.values()];
}

r.get('/weeks', async (c) => {
  const today = date(c.req.query('today') ?? new Date().toISOString().slice(0, 10), 'Today');
  const to = weekStart(today);
  const from = c.req.query('from') ? weekStart(date(c.req.query('from'), 'From')) : addDays(to, -7 * 52);
  return c.json({ weeks: (await weeks(c, from, to)).reverse() });
});

r.put('/weeks/:week', async (c) => {
  const w = date(c.req.param('week'), 'Week');
  if (weekStart(w) !== w) fail(400, 'Week must start on a Sunday.');
  const b = await body(c);
  const f = {
    weekly_tons: num(b.weekly_tons, 'Weekly tons'),
    planned_tons: num(b.planned_tons, 'Planned tons'),
    rejected_batches: num(b.rejected_batches, 'Rejected batches'),
    note: text(b.note),
  };
  await c.env.DB.prepare(
    `INSERT INTO roastery_weeks (week_start, weekly_tons, planned_tons, rejected_batches, note) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(week_start) DO UPDATE SET weekly_tons = excluded.weekly_tons, planned_tons = excluded.planned_tons,
     rejected_batches = excluded.rejected_batches, note = excluded.note`,
  )
    .bind(w, f.weekly_tons, f.planned_tons, f.rejected_batches, f.note)
    .run();
  await log(c, 'update', 'week', null, { week_start: w, ...f });
  return c.json({ ok: true });
});

// The weekly report's figures: roasting against plan, mix, stock cover and what needs attention (worker/week-overview.ts).
r.get('/weeks/:week/overview', async (c) => {
  const w = date(c.req.param('week'), 'Week');
  if (weekStart(w) !== w) fail(400, 'Week must start on a Sunday.');
  const today = date(c.req.query('today') ?? new Date().toISOString().slice(0, 10), 'Today');
  return c.json({ overview: await loadOverview(c.env.DB, w, today) });
});

// Everything that happened in one week (Sunday to Saturday), for the weekly Excel export.
// tz is the user's offset from UTC in minutes (east positive), so the activity log is cut at local midnight.
r.get('/weeks/:week/report', async (c) => {
  const w = date(c.req.param('week'), 'Week');
  if (weekStart(w) !== w) fail(400, 'Week must start on a Sunday.');
  const end = addDays(w, 6);
  const tz = Math.max(-840, Math.min(840, Number(c.req.query('tz')) || 0));
  const utcAt = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - tz * 60000).toISOString().slice(0, 19).replace('T', ' ');
  const latestOnOrBefore = (cmp: string) =>
    `SELECT item_id, date, quantity FROM (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY date DESC) AS n FROM roastery_stock_levels WHERE date ${cmp} ?
     ) WHERE n = 1`;
  const db = c.env.DB;
  const [entries, days, groups, items, counts, before, atEnd, orders, activity] = await db.batch([
    db.prepare('SELECT date, product_id, quantity FROM roastery_production WHERE date BETWEEN ? AND ?').bind(w, end),
    db.prepare('SELECT date, day_off, note FROM roastery_days WHERE date BETWEEN ? AND ?').bind(w, end),
    db.prepare('SELECT * FROM roastery_stock_groups ORDER BY kind, sort_order, id'),
    db.prepare('SELECT * FROM roastery_stock_items ORDER BY group_id, sort_order, id'),
    db.prepare('SELECT item_id, date, quantity FROM roastery_stock_levels WHERE date BETWEEN ? AND ? ORDER BY date, item_id').bind(w, end),
    db.prepare(latestOnOrBefore('<')).bind(w),
    db.prepare(latestOnOrBefore('<=')).bind(end),
    db.prepare(
      `SELECT o.*, g.name AS group_name FROM roastery_orders o LEFT JOIN roastery_stock_groups g ON g.id = o.group_id
       WHERE o.eta BETWEEN ? AND ? ORDER BY o.eta, o.id`,
    ).bind(w, end),
    db.prepare(
      `SELECT a.id, a.at, a.action, a.entity, a.entity_id, a.details, a.department_id,
              u.name AS user_name, u.email AS user_email, d.name AS department_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = a.department_id
       WHERE a.department_id = ? AND a.at >= ? AND a.at < ? ORDER BY a.id`,
    ).bind(c.get('deptId'), utcAt(w), utcAt(addDays(w, 7))),
  ]);
  return c.json({
    week: (await weeks(c, w, w))[0],
    days: Array.from({ length: 7 }, (_, i) => addDays(w, i)),
    entries: entries.results,
    day_info: days.results,
    stock: { groups: groups.results, items: items.results, counts: counts.results, before: before.results, at_end: atEnd.results },
    orders: orders.results,
    // The activity log covers every tab, so staff do not get it.
    activity: c.get('user').sections ? null : activity.results,
  });
});

// ---------- dashboard ----------

r.get('/summary', async (c) => {
  const today = date(c.req.query('today') ?? new Date().toISOString().slice(0, 10), 'Today');
  const monthStart = today.slice(0, 8) + '01';
  const day = Number(today.slice(8));
  const lastMonthStart = addDays(monthStart, -1).slice(0, 8) + '01';
  const lastMonthSameDay = addDays(lastMonthStart, Math.min(day, Number(addDays(monthStart, -1).slice(8))) - 1);
  const tonsBetween = (a: string, b: string) =>
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(p.quantity * COALESCE(pr.kg_per_unit, 0)) / 1000.0, 0) AS tons
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id WHERE p.date BETWEEN ? AND ?`,
    ).bind(a, b);
  const [month, lastMonth, products, lastEntry] = await c.env.DB.batch([
    tonsBetween(monthStart, today),
    tonsBetween(lastMonthStart, lastMonthSameDay),
    c.env.DB.prepare(
      `SELECT pr.id, pr.name, pr.code, pr.unit, pr.kg_per_unit, SUM(p.quantity) AS quantity
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id
       WHERE p.date BETWEEN ? AND ? GROUP BY pr.id ORDER BY SUM(p.quantity * COALESCE(pr.kg_per_unit, 0)) DESC, SUM(p.quantity) DESC`,
    ).bind(monthStart, today),
    c.env.DB.prepare('SELECT MAX(date) AS date FROM roastery_production'),
  ]);
  const thisWeek = weekStart(today);
  return c.json({
    today,
    month_tons: (month.results[0] as any).tons,
    last_month_tons: (lastMonth.results[0] as any).tons,
    last_month_to: lastMonthSameDay,
    products: products.results,
    last_entry: (lastEntry.results[0] as any).date,
    weeks: await weeks(c, addDays(thisWeek, -7 * 25), thisWeek),
  });
});

// ---------- factory updates ----------
// Free-form: any headings and points, so the factory can report whatever happened that week.

interface UpdateRow { id: number; date: string; title: string; sections: string; created_at: string; updated_at: string; updated_by_name: string | null }
const parseUpdate = (u: UpdateRow) => ({ ...u, sections: JSON.parse(u.sections) as Section[] });
const updateBody = async (c: Ctx) => {
  const b = await body(c);
  let sections: Section[] = [];
  try {
    sections = cleanSections(b.sections);
  } catch (e) {
    fail(400, (e as Error).message);
  }
  return { date: date(b.date), title: text(b.title, 150), sections, seen: typeof b.updated_at === 'string' ? b.updated_at : null };
};
const UPDATE_SELECT = `SELECT f.id, f.date, f.title, f.sections, f.created_at, f.updated_at, u.name AS updated_by_name
  FROM roastery_factory_updates f LEFT JOIN users u ON u.id = f.updated_by`;

r.get('/updates', async (c) => {
  const from = c.req.query('from');
  const to = c.req.query('to');
  const q = from && to
    ? c.env.DB.prepare(`${UPDATE_SELECT} WHERE f.date BETWEEN ? AND ? ORDER BY f.date DESC`).bind(date(from, 'From'), date(to, 'To'))
    : c.env.DB.prepare(`${UPDATE_SELECT} ORDER BY f.date DESC`);
  const { results } = await q.all<UpdateRow>();
  return c.json({ updates: results.map(parseUpdate) });
});

r.post('/updates', async (c) => {
  const { seen: _seen, ...u } = await updateBody(c);
  const me = c.get('user').id;
  const row = await c.env.DB.prepare(
    `INSERT INTO roastery_factory_updates (date, title, sections, created_by, updated_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date) DO NOTHING RETURNING id`,
  )
    .bind(u.date, u.title, JSON.stringify(u.sections), me, me)
    .first<{ id: number }>();
  if (!row) return fail(409, 'There is already an update for this date. Open it and edit it instead.');
  await log(c, 'create', 'factory update', row.id, u);
  return c.json({ id: row.id }, 201);
});

r.patch('/updates/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare('SELECT date, title, sections FROM roastery_factory_updates WHERE id = ?').bind(id).first<{ date: string; title: string; sections: string }>();
  if (!before) return fail(404, 'Update not found.');
  // The editor sends the updated_at it opened; a newer save by someone else is not silently overwritten.
  const { seen, ...u } = await updateBody(c);
  let changes = 0;
  try {
    const res = await c.env.DB.prepare(
      "UPDATE roastery_factory_updates SET date = ?, title = ?, sections = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ? AND (? IS NULL OR updated_at = ?)",
    )
      .bind(u.date, u.title, JSON.stringify(u.sections), c.get('user').id, id, seen, seen)
      .run();
    changes = res.meta.changes;
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'There is already an update for this date.');
    throw e;
  }
  if (!changes) return fail(409, 'Someone else saved this update after you opened it. Copy your changes, then reload the page to see theirs.');
  await log(c, 'update', 'factory update', id, { before: { ...before, sections: JSON.parse(before.sections) }, after: u });
  return c.json({ ok: true });
});

r.delete('/updates/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare('SELECT date, title, sections FROM roastery_factory_updates WHERE id = ?').bind(id).first<{ date: string; title: string; sections: string }>();
  if (!before) return fail(404, 'Update not found.');
  await c.env.DB.prepare('DELETE FROM roastery_factory_updates WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'factory update', id, { ...before, sections: JSON.parse(before.sections) });
  return c.json({ ok: true });
});

// ---------- roasting batches ----------
// Like the roastery's PRODUCTION UPDATES sheet: each day, the number of batches of each blend, the rejection in kg
// and a note. Each line keeps the kg a batch it was saved with, and the minutes and staff of the blend's roaster,
// for kg per machine hour and per labour hour.

// A save's version stamp: the time to the millisecond plus a random part, so two saves never share one.
const saveToken = () => `${new Date().toISOString()} ${crypto.randomUUID().slice(0, 8)}`;
const MACHINE_COLS = 'id, name, batch_capacity_kg, minutes_per_batch, staff, active, sort_order, note';
// Minutes for one batch: more than 0 and at most 10 hours. Staff: a head count, at most 100.
const minutes = (v: unknown, field: string) => {
  const m = num(v, field);
  if (m != null && (m <= 0 || m > 600)) fail(400, `${field} must be more than 0 and at most 600.`);
  return m;
};
const staff = (v: unknown, field: string) => {
  const n = num(v, field);
  if (n != null && n > 100) fail(400, `${field} can be at most 100.`);
  return n;
};
const machineBody = (b: Record<string, unknown>) => ({
  name: str(b.name, 'Name', 80),
  batch_capacity_kg: num(b.batch_capacity_kg, 'Batch capacity'),
  minutes_per_batch: minutes(b.minutes_per_batch, 'Minutes a batch'),
  staff: staff(b.staff, 'Staff'),
  note: text(b.note, 300),
});
r.get('/machines', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${MACHINE_COLS} FROM roastery_machines ORDER BY sort_order, id`).all();
  return c.json({ machines: results });
});

r.post('/machines', async (c) => {
  const b = await body(c);
  const m = { ...machineBody(b), active: b.active === false ? 0 : 1 };
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO roastery_machines (name, batch_capacity_kg, minutes_per_batch, staff, note, active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM roastery_machines)) RETURNING ${MACHINE_COLS}`,
    )
      .bind(m.name, m.batch_capacity_kg, m.minutes_per_batch, m.staff, m.note, m.active)
      .first<{ id: number }>();
    await log(c, 'create', 'machine', row!.id, m);
    return c.json({ machine: row }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, `${m.name} is already in the list.`);
    throw e;
  }
});

r.patch('/machines/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${MACHINE_COLS} FROM roastery_machines WHERE id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Machine not found.');
  const b = await body(c);
  const m = { ...machineBody({ ...before, ...b }), active: (b.active ?? before.active) ? 1 : 0 };
  try {
    const row = await c.env.DB.prepare(
      `UPDATE roastery_machines SET name = ?, batch_capacity_kg = ?, minutes_per_batch = ?, staff = ?, note = ?, active = ? WHERE id = ? RETURNING ${MACHINE_COLS}`,
    )
      .bind(m.name, m.batch_capacity_kg, m.minutes_per_batch, m.staff, m.note, m.active, id)
      .first();
    await log(c, 'update', 'machine', id, { before, after: m });
    return c.json({ machine: row });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, `${m.name} is already in the list.`);
    throw e;
  }
});

// ---------- roasting sheets ----------
// Roasting batches are the PRODUCTION UPDATES workbook: one sheet a month, kept cell by cell with its own formulas.

const nextMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};
type SheetRow = { month: string; tab: string; data: string; updated_at: string };
const loadSheet = async (c: Ctx, m: string) => {
  const row = await c.env.DB.prepare('SELECT month, tab, data, updated_at FROM roastery_roast_sheets WHERE month = ?').bind(m).first<SheetRow>();
  if (!row) fail(404, 'There is no sheet for that month.');
  return { ...row!, sheet: JSON.parse(row!.data) as SheetData };
};
// Writes a sheet only if nobody else wrote it since it was read; false if they did.
const writeSheet = async (c: Ctx, m: string, seen: string, data: SheetData) => {
  const res = await c.env.DB.prepare('UPDATE roastery_roast_sheets SET data = ?, updated_by = ?, updated_at = ? WHERE month = ? AND updated_at = ?')
    .bind(JSON.stringify(data), c.get('user').id, saveToken(), m, seen)
    .run();
  return res.meta.changes > 0;
};

r.get('/roast-sheets', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT month, tab FROM roastery_roast_sheets ORDER BY month').all<{ month: string; tab: string }>();
  const last = results.at(-1)?.month;
  // The next month can be started once it has begun.
  const can_start = last && nextMonth(last) <= saudiToday().slice(0, 7) ? nextMonth(last) : null;
  return c.json({ sheets: results, can_start });
});

r.get('/roast-sheets/:month', async (c) => {
  const s = await loadSheet(c, monthParam(c.req.param('month')));
  return c.json({ month: s.month, tab: s.tab, data: s.sheet });
});

// Starts the next month as a copy of the last sheet, like copying the tab in Excel.
r.post('/roast-sheets', async (c) => {
  const m = monthParam((await body<{ month?: unknown }>(c)).month);
  const last = await c.env.DB.prepare('SELECT month, data FROM roastery_roast_sheets ORDER BY month DESC LIMIT 1').first<{ month: string; data: string }>();
  if (!last) return fail(400, 'There is no sheet to copy.');
  if (m !== nextMonth(last.month)) fail(400, `The next sheet to start is ${tabName(nextMonth(last.month))}.`);
  if (m > saudiToday().slice(0, 7)) fail(400, 'That month has not started yet.');
  const data = newMonth(JSON.parse(last.data), m);
  try {
    await c.env.DB.prepare('INSERT INTO roastery_roast_sheets (month, tab, data, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(m, tabName(m), JSON.stringify(data), c.get('user').id, saveToken())
      .run();
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'That month was just started by someone else. Reload the page.');
    throw e;
  }
  await log(c, 'create', 'roasting sheet', null, { month: m, tab: tabName(m), copied_from: last.month });
  return c.json({ month: m, tab: tabName(m) }, 201);
});

// Changes cells. Each change says what the cell held when it was read (as typed: =formula, number, text or date), so a
// cell someone else changed since is never overwritten. A change with a shift is that shift's part of the cell.
r.patch('/roast-sheets/:month', async (c) => {
  const m = monthParam(c.req.param('month'));
  const b = await body<{ changes?: unknown; cols?: unknown; drip_answered?: unknown }>(c);
  const dripAnswered = b.drip_answered === true;
  if (!Array.isArray(b.changes) || (!b.changes.length && !dripAnswered)) fail(400, 'Nothing to change.');
  const changes = b.changes as { cell?: unknown; from?: unknown; to?: unknown; shift?: unknown }[];
  if (changes.length > 5000) fail(400, 'At most 5,000 cells can change at once.');
  const parsed = changes.map((x) => {
    const cell = typeof x?.cell === 'string' ? x.cell.toUpperCase() : '';
    const p = parseAddr(cell);
    if (!p || p.row > MAX_ROW || p.col > MAX_COL) fail(400, `${cell || 'A cell'} is outside the sheet.`);
    if (typeof x.from !== 'string' || typeof x.to !== 'string') fail(400, `Change to ${cell} is incomplete.`);
    if ((x.to as string).length > 500) fail(400, `${cell} can hold at most 500 characters.`);
    if (x.shift !== undefined && x.shift !== 'day' && x.shift !== 'night') fail(400, `Change to ${cell} has an unknown shift.`);
    return { cell, p: p!, from: x.from as string, to: x.to as string, shift: x.shift as Shift | undefined };
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const s = await loadSheet(c, m);
    const cells = s.sheet.cells;
    // Blends are columns: once one is added, a page opened before it would write into the wrong column.
    if (b.cols !== s.sheet.maxCol) fail(409, 'The list of beans has changed. Refresh this page, then enter the figures again.');
    const answered = dripAnswered && s.sheet.askDrip !== undefined;
    if (answered) delete s.sheet.askDrip;
    // A cell already entered by shift is only changed by shift: writing the total would lose what each shift typed.
    const stale = parsed.filter((x) => (x.shift ? shiftInput(s.sheet, x.cell, x.shift) !== x.from : s.sheet.shifts?.[x.cell] || cellInput(cells[x.cell]) !== x.from)).map((x) => x.cell);
    if (stale.length) fail(409, `Someone else changed ${stale.slice(0, 5).join(', ')}${stale.length > 5 ? '…' : ''} since you opened the sheet. It has been reloaded.`);
    const done: { cell: string; shift?: Shift; before: string; after: string }[] = [];
    for (const x of parsed) {
      if (x.shift) {
        try {
          setShift(s.sheet, x.cell, x.shift, x.to);
        } catch (e) {
          return fail(400, `${x.cell} ${(e as Error).message}.`);
        }
        if (x.from !== x.to.trim()) done.push({ cell: x.cell, shift: x.shift, before: x.from, after: x.to.trim() });
        continue;
      }
      const old = cells[x.cell];
      const isDate = old?.s != null && s.sheet.styles[old.s]?.fmt?.includes('mmm') === true;
      let next: Omit<Cell, 's'> | null;
      try {
        next = readInput(x.to, isDate);
      } catch (e) {
        return fail(400, `${x.cell}: ${(e as Error).message}`);
      }
      const merged: Cell = { ...(next ?? {}), ...(old?.s != null ? { s: old.s } : {}) };
      if (Object.keys(merged).length) cells[x.cell] = merged;
      else delete cells[x.cell];
      s.sheet.maxRow = Math.max(s.sheet.maxRow, x.p.row);
      s.sheet.maxCol = Math.max(s.sheet.maxCol, x.p.col);
      if (x.from !== cellInput(cells[x.cell])) done.push({ cell: x.cell, before: x.from, after: cellInput(cells[x.cell]) });
    }
    if (!done.length && !answered) return c.json({ ok: true });
    if (await writeSheet(c, m, s.updated_at, s.sheet)) {
      await log(c, 'update', 'roasting sheet', null, { month: m, tab: s.tab, changes: done, ...(answered ? { drip_totals_answered: true } : {}) });
      return c.json({ ok: true });
    }
  }
  return fail(409, 'The sheet is being changed by someone else. Try again.');
});

// ---------- packaging ----------
// What was packed each day, for which product and from which roast date, and packaging material stock counts.

r.get('/packing', async (c) => {
  const from = date(c.req.query('from'), 'From');
  const to = date(c.req.query('to'), 'To');
  if (to < from) fail(400, 'From must be before To.');
  const [lines, days] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, date, seq, product_id, quantity, roast_date, note FROM roastery_packing WHERE date BETWEEN ? AND ? ORDER BY date, seq').bind(from, to),
    c.env.DB.prepare('SELECT date, updated_at FROM roastery_packing_days WHERE date BETWEEN ? AND ?').bind(from, to),
  ]);
  return c.json({ from, to, lines: lines.results, days: days.results });
});

// Saves one day's packing, replacing what was there. Guarded like a machine's day: a newer save is never overwritten.
r.put('/packing/:date', async (c) => {
  const d = date(c.req.param('date'));
  const b = await body<{ lines?: any[]; updated_at?: unknown }>(c);
  if (!Array.isArray(b.lines)) fail(400, 'Lines are required.');
  if (b.lines!.length > 300) fail(400, 'A day can have at most 300 lines.');
  const ids = new Set(((await c.env.DB.prepare('SELECT id FROM roastery_products').all<{ id: number }>()).results).map((p) => p.id));
  const lines = b.lines!.map((x, i) => {
    const product_id = Number(x?.product_id);
    if (!ids.has(product_id)) fail(400, `Choose a product on line ${i + 1}.`);
    const quantity = num(x?.quantity, `Quantity on line ${i + 1}`, { allowNull: false })!;
    if (quantity <= 0) fail(400, `Quantity on line ${i + 1} must be more than 0.`);
    const roast_date = x?.roast_date ? date(x.roast_date, `Roast date on line ${i + 1}`) : null;
    if (roast_date && roast_date > d) fail(400, `Roast date on line ${i + 1} is after the packing date.`);
    return { seq: i + 1, product_id, quantity, roast_date, note: text(x?.note, 300) };
  });
  const seen = typeof b.updated_at === 'string' ? b.updated_at : null;
  const before = await c.env.DB.prepare('SELECT product_id, quantity, roast_date, note FROM roastery_packing WHERE date = ? ORDER BY seq').bind(d).all();
  const token = saveToken();
  const me = c.get('user').id;
  const mine = 'EXISTS (SELECT 1 FROM roastery_packing_days WHERE date = ? AND updated_at = ?)';
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO roastery_packing_days (date, updated_by, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET updated_by = excluded.updated_by, updated_at = excluded.updated_at WHERE roastery_packing_days.updated_at IS ?`,
    ).bind(d, me, token, seen),
    c.env.DB.prepare(`DELETE FROM roastery_packing WHERE date = ? AND ${mine}`).bind(d, d, token),
    ...lines.map((x) =>
      c.env.DB.prepare(
        `INSERT INTO roastery_packing (date, seq, product_id, quantity, roast_date, note, updated_by) SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${mine}`,
      ).bind(d, x.seq, x.product_id, x.quantity, x.roast_date, x.note, me, d, token),
    ),
  ]);
  if (!res[0].meta.changes) return fail(409, 'Someone else saved packing for this day after you opened it. Reload the page to see their changes.');
  await log(c, 'update', 'packing', null, { date: d, before: before.results, after: lines });
  return c.json({ ok: true, updated_at: token });
});

const MATERIAL_COLS = 'id, name, unit, low_level, active, sort_order, note, oracle_item, used_for, daily_use';
const materialBody = (b: Record<string, unknown>) => ({
  name: str(b.name, 'Name', 80),
  unit: text(b.unit, 20) || 'pcs',
  low_level: num(b.low_level, 'Low stock level'),
  note: text(b.note, 300),
  oracle_item: oracleItem(b.oracle_item),
  used_for: usedFor(b.used_for),
  daily_use: num(b.daily_use, 'Average daily consumption'),
});

// The warehouse item a material is linked to: its Oracle code. Packaging stock only comes from the warehouse's report.
const oracleItem = (v: unknown) => {
  const s = text(v, 40).toUpperCase();
  if (!s) fail(400, 'Oracle item code is required: packaging stock comes from the Warehouse On Hand report.');
  if (!/^[A-Z0-9-]{1,40}$/.test(s)) fail(400, 'Oracle item code: letters, digits and hyphens only.');
  return s;
};
// The products a material packs: a JSON array of product ids, or "all".
const usedFor = (v: unknown) => {
  const x = typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return []; } })() : v;
  if (x === 'all') return '"all"';
  return JSON.stringify([...new Set((Array.isArray(x) ? x : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b));
};

// Materials and their stock, which is the latest count from the Warehouse On Hand report.
r.get('/pack-materials', async (c) => {
  const [materials, moves] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${MATERIAL_COLS} FROM roastery_pack_materials ORDER BY sort_order, id`),
    c.env.DB.prepare(
      `SELECT m.id, m.material_id, m.date, m.kind, m.quantity, m.note, m.created_at, u.name AS created_by_name
       FROM roastery_pack_material_moves m LEFT JOIN users u ON u.id = m.created_by ORDER BY m.date, m.id`,
    ),
  ]);
  return c.json({ materials: materials.results, moves: moves.results });
});

r.post('/pack-materials', async (c) => {
  const m = materialBody(await body(c));
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO roastery_pack_materials (name, unit, low_level, note, oracle_item, used_for, daily_use, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM roastery_pack_materials)) RETURNING ${MATERIAL_COLS}`,
    )
      .bind(m.name, m.unit, m.low_level, m.note, m.oracle_item, m.used_for, m.daily_use)
      .first<{ id: number }>();
    await log(c, 'create', 'packaging material', row!.id, m);
    if (m.oracle_item) await syncPackStock(c.env, c.get('user').id);
    return c.json({ material: row }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A material with that name already exists.');
    throw e;
  }
});

r.patch('/pack-materials/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${MATERIAL_COLS} FROM roastery_pack_materials WHERE id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Material not found.');
  const b = await body(c);
  const m = { ...materialBody({ ...before, ...b }), active: (b.active ?? before.active) ? 1 : 0 };
  try {
    const row = await c.env.DB.prepare(
      `UPDATE roastery_pack_materials SET name = ?, unit = ?, low_level = ?, note = ?, oracle_item = ?, used_for = ?, daily_use = ?, active = ? WHERE id = ? RETURNING ${MATERIAL_COLS}`,
    )
      .bind(m.name, m.unit, m.low_level, m.note, m.oracle_item, m.used_for, m.daily_use, m.active, id)
      .first();
    await log(c, 'update', 'packaging material', id, { before, after: m });
    if (m.oracle_item && (m.oracle_item !== before.oracle_item || (m.active && !before.active))) await syncPackStock(c.env, c.get('user').id);
    return c.json({ material: row });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A material with that name already exists.');
    throw e;
  }
});

// Today in Saudi Arabia (UTC+3, no daylight saving), where the roastery is.
const saudiToday = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

// ---------- green bean samples ----------
// Samples sent by suppliers, each with its cupping score and result. Entered by hand or uploaded from the team's sheet.
const SAMPLE_COLS = 's.id, s.origin, s.supplier, s.lot, s.process, s.grade, s.received_date, s.bean_status, s.result, s.cupping_score, s.qty_g, s.note, s.sheet_key, s.created_at, s.updated_at';
const sampleBody = (b: Record<string, unknown>) => {
  const received = b.received_date === null || b.received_date === undefined || b.received_date === '' ? null : date(b.received_date, 'Received date');
  if (received && received > saudiToday()) fail(400, 'The received date is in the future.');
  const result = String(b.result ?? 'pending');
  if (!(RESULTS as readonly string[]).includes(result)) fail(400, 'Result must be pending, approved or not approved.');
  const score = num(b.cupping_score, 'Cupping score');
  if (score !== null && score > 100) fail(400, 'Cupping score must be from 0 to 100.');
  const qty = num(b.qty_g, 'Qty');
  if (qty !== null && qty > 1000) fail(400, 'Qty must be from 0 to 1,000 g.');
  return {
    origin: str(b.origin, 'Origin', LIMITS.origin),
    supplier: text(b.supplier, LIMITS.supplier),
    lot: text(b.lot, LIMITS.lot),
    process: text(b.process, LIMITS.process),
    grade: text(b.grade, LIMITS.grade),
    received_date: received,
    bean_status: text(b.bean_status, LIMITS.bean_status),
    result,
    cupping_score: score,
    qty_g: qty,
    note: text(b.note, LIMITS.note),
  };
};
type Sample = ReturnType<typeof sampleBody>;
const insertSample = (c: Ctx, s: Sample, key: string | null = null) =>
  c.env.DB.prepare(
    `INSERT INTO roastery_green_samples (origin, supplier, lot, process, grade, received_date, bean_status, result, cupping_score, qty_g, note, sheet_key, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  ).bind(s.origin, s.supplier, s.lot, s.process, s.grade, s.received_date, s.bean_status, s.result, s.cupping_score, s.qty_g, s.note, key, c.get('user').id);

r.get('/samples', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${SAMPLE_COLS}, u.name AS created_by_name FROM roastery_green_samples s LEFT JOIN users u ON u.id = s.created_by
     ORDER BY s.received_date IS NULL, s.received_date DESC, s.id DESC`,
  ).all();
  return c.json({ samples: results });
});

r.post('/samples', async (c) => {
  const s = sampleBody(await body(c));
  const row = await insertSample(c, s).first<{ id: number }>();
  await log(c, 'create', 'green bean sample', row!.id, s);
  return c.json({ id: row!.id }, 201);
});

r.patch('/samples/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${SAMPLE_COLS} FROM roastery_green_samples s WHERE s.id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Sample not found.');
  const s = sampleBody({ ...before, ...(await body(c)) });
  await c.env.DB.prepare(
    `UPDATE roastery_green_samples SET origin = ?, supplier = ?, lot = ?, process = ?, grade = ?, received_date = ?, bean_status = ?,
     result = ?, cupping_score = ?, qty_g = ?, note = ?, updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(s.origin, s.supplier, s.lot, s.process, s.grade, s.received_date, s.bean_status, s.result, s.cupping_score, s.qty_g, s.note, id)
    .run();
  await log(c, 'update', 'green bean sample', id, { before, after: s });
  return c.json({ ok: true });
});

r.delete('/samples/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${SAMPLE_COLS} FROM roastery_green_samples s WHERE s.id = ?`).bind(id).first();
  if (!before) return fail(404, 'Sample not found.');
  await c.env.DB.prepare('DELETE FROM roastery_green_samples WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'green bean sample', id, before);
  return c.json({ ok: true });
});

// Adds the samples read from an uploaded sheet. The whole sheet is sent; rows uploaded before (same sheetKey, matched
// one for one) are skipped, so uploading the same sheet again adds nothing.
r.post('/samples/import', async (c) => {
  const b = await body<{ rows?: Record<string, unknown>[]; file?: unknown }>(c);
  if (!Array.isArray(b.rows) || !b.rows.length) fail(400, 'No samples to import.');
  if (b.rows!.length > 5000) fail(400, 'At most 5,000 rows at a time.');
  const rows = b.rows!.map((x, i) => {
    try {
      const s = sampleBody(x);
      const sheet_date = text(x.sheet_date, LIMITS.sheet_date);
      return { s, sheet_date, key: sheetKey({ ...s, sheet_date }) };
    } catch (e) {
      return fail(400, `Sheet row ${Number(x.row) || i + 1}: ${(e as Error).message}`);
    }
  });
  const stored = (await c.env.DB.prepare('SELECT id, origin, supplier, lot, process, received_date, sheet_key FROM roastery_green_samples').all<any>()).results;
  const { isNew, byHand } = uploadNew(rows.map((x) => ({ ...x.s, sheet_date: x.sheet_date })), stored);
  const fresh = rows.filter((_, i) => isNew[i]);
  // A sample entered by hand that the sheet also has takes the row's sheetKey, so editing it later keeps it matched.
  const claim = byHand.map((m) =>
    c.env.DB.prepare('UPDATE roastery_green_samples SET sheet_key = ? WHERE id = ? AND sheet_key IS NULL').bind(rows[m.row].key, stored[m.sample].id),
  );
  const done = fresh.length || claim.length ? await c.env.DB.batch<{ id: number }>([...fresh.map((x) => insertSample(c, x.s, x.key)), ...claim]) : [];
  const ids = done.slice(0, fresh.length).map((r) => r.results[0]?.id);
  // Short details per sample, so a large upload still fits in one audit row.
  await log(c, 'import', 'green bean samples', null, {
    file: text(b.file, 200),
    added: fresh.length,
    skipped: rows.length - fresh.length,
    linked_to_hand_entered: byHand.map((m) => stored[m.sample].id),
    samples: fresh.map((x, i) => [ids[i], x.s.origin, x.s.supplier, x.s.lot, x.s.received_date, x.s.result, x.s.cupping_score]),
  });
  return c.json({ added: fresh.length, skipped: rows.length - fresh.length });
});

// ---------- maintenance ----------
// Planned maintenance jobs (planned date, then when the job started and ended) and machine downtime. Machines are named freely.
const JOB_COLS = 'j.id, j.machine, j.job, j.planned_date, j.started_at, j.ended_at, j.done_by, j.spare_parts, j.note, j.created_at, j.updated_at';
const DOWN_COLS = 'd.id, d.machine, d.down_at, d.up_at, d.reason, d.fix, d.note, d.created_at, d.updated_at';
const when = (v: unknown, field: string) => {
  if (typeof v !== 'string' || !dateTime(v)) fail(400, `${field} must be a date and time.`);
  return v as string;
};
const maybeWhen = (v: unknown, field: string) => (v === null || v === undefined || v === '' ? null : when(v, field));
// Saudi time now, with a few minutes of slack for a phone whose clock runs a little fast
const latest = () => new Date(Date.now() + 3 * 3_600_000 + 5 * 60_000).toISOString().slice(0, 16);
const jobBody = (b: Record<string, unknown>) => {
  const started = maybeWhen(b.started_at, 'Started');
  const ended = maybeWhen(b.ended_at, 'Ended');
  const now = latest();
  if (started && started > now) fail(400, 'Started is in the future.');
  if (ended && ended > now) fail(400, 'Ended is in the future.');
  if (ended && !started) fail(400, 'Fill in when the job started.');
  if (started && ended && ended < started) fail(400, 'Ended is before it started.'); // the same minute is a quick job
  return {
    machine: str(b.machine, 'Machine', 80),
    job: str(b.job, 'Job', 200),
    planned_date: date(b.planned_date, 'Planned date'),
    started_at: started,
    ended_at: ended,
    done_by: text(b.done_by, 80),
    spare_parts: text(b.spare_parts, 300),
    note: text(b.note, 500),
  };
};
const downBody = (b: Record<string, unknown>) => {
  const down = when(b.down_at, 'Went down');
  const up = maybeWhen(b.up_at, 'Back up');
  const now = latest();
  if (down > now) fail(400, 'Went down is in the future.');
  if (up && up > now) fail(400, 'Back up is in the future.');
  if (up && up <= down) fail(400, 'Back up must be after it went down.');
  return { machine: str(b.machine, 'Machine', 80), down_at: down, up_at: up, reason: str(b.reason, 'Reason', 300), fix: text(b.fix, 300), note: text(b.note, 500) };
};

r.get('/maintenance', async (c) => {
  const [jobs, downtime, machines] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${JOB_COLS}, u.name AS created_by_name FROM roastery_maint_jobs j LEFT JOIN users u ON u.id = j.created_by ORDER BY j.planned_date DESC, j.id DESC`),
    c.env.DB.prepare(`SELECT ${DOWN_COLS}, u.name AS created_by_name FROM roastery_downtime d LEFT JOIN users u ON u.id = d.created_by ORDER BY d.down_at DESC, d.id DESC`),
    c.env.DB.prepare('SELECT name FROM roastery_machines WHERE active = 1 ORDER BY sort_order, id'),
  ]);
  return c.json({ jobs: jobs.results, downtime: downtime.results, machines: (machines.results as { name: string }[]).map((m) => m.name) });
});

r.post('/maint-jobs', async (c) => {
  const j = jobBody(await body(c));
  const row = await c.env.DB.prepare(
    `INSERT INTO roastery_maint_jobs (machine, job, planned_date, started_at, ended_at, done_by, spare_parts, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(j.machine, j.job, j.planned_date, j.started_at, j.ended_at, j.done_by, j.spare_parts, j.note, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'maintenance job', row!.id, j);
  return c.json({ id: row!.id }, 201);
});

r.patch('/maint-jobs/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${JOB_COLS} FROM roastery_maint_jobs j WHERE j.id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Job not found.');
  const j = jobBody({ ...before, ...(await body(c)) });
  await c.env.DB.prepare(
    `UPDATE roastery_maint_jobs SET machine = ?, job = ?, planned_date = ?, started_at = ?, ended_at = ?, done_by = ?, spare_parts = ?, note = ?, updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(j.machine, j.job, j.planned_date, j.started_at, j.ended_at, j.done_by, j.spare_parts, j.note, id)
    .run();
  await log(c, 'update', 'maintenance job', id, { before, after: j });
  return c.json({ ok: true });
});

r.delete('/maint-jobs/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${JOB_COLS} FROM roastery_maint_jobs j WHERE j.id = ?`).bind(id).first();
  if (!before) return fail(404, 'Job not found.');
  await c.env.DB.prepare('DELETE FROM roastery_maint_jobs WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'maintenance job', id, before);
  return c.json({ ok: true });
});

r.post('/downtime', async (c) => {
  const d = downBody(await body(c));
  const row = await c.env.DB.prepare(
    `INSERT INTO roastery_downtime (machine, down_at, up_at, reason, fix, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(d.machine, d.down_at, d.up_at, d.reason, d.fix, d.note, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'downtime', row!.id, d);
  return c.json({ id: row!.id }, 201);
});

r.patch('/downtime/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${DOWN_COLS} FROM roastery_downtime d WHERE d.id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Downtime not found.');
  const d = downBody({ ...before, ...(await body(c)) });
  await c.env.DB.prepare(
    `UPDATE roastery_downtime SET machine = ?, down_at = ?, up_at = ?, reason = ?, fix = ?, note = ?, updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(d.machine, d.down_at, d.up_at, d.reason, d.fix, d.note, id)
    .run();
  await log(c, 'update', 'downtime', id, { before, after: d });
  return c.json({ ok: true });
});

r.delete('/downtime/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${DOWN_COLS} FROM roastery_downtime d WHERE d.id = ?`).bind(id).first();
  if (!before) return fail(404, 'Downtime not found.');
  await c.env.DB.prepare('DELETE FROM roastery_downtime WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'downtime', id, before);
  return c.json({ ok: true });
});

// ---------- B2B ----------
// Per month: how much of each product was produced (from daily production) and how much was sold (typed in).
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthParam = (v: unknown) => {
  if (typeof v !== 'string' || !MONTH.test(v)) fail(400, 'Month must be YYYY-MM.');
  return v as string;
};

r.get('/b2b', async (c) => {
  const month = monthParam(c.req.query('month'));
  const [products, lines] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, code, old_code, name, unit, b2b, active FROM roastery_products ORDER BY sort_order, id'),
    c.env.DB.prepare('SELECT product_id, required, completed, updated_at FROM roastery_b2b WHERE month = ?').bind(month),
  ]);
  const warehouse = await b2bWarehouse(c.env.DB, products.results as any[], month, saudiToday().slice(0, 7));
  return c.json({ month, products: products.results, lines: lines.results, warehouse });
});

// Saves the required and completed figures typed for a month. Only the items sent change; both empty clears the item.
r.put('/b2b/:month', async (c) => {
  const month = monthParam(c.req.param('month'));
  if (month > saudiToday().slice(0, 7)) fail(400, 'That month has not started yet.');
  const b = await body<{ lines?: { product_id?: unknown; required?: unknown; completed?: unknown }[] }>(c);
  if (!Array.isArray(b.lines) || !b.lines.length) fail(400, 'Nothing to save.');
  if (b.lines!.length > 500) fail(400, 'Too many items.');
  const names = new Map(
    ((await c.env.DB.prepare('SELECT id, name FROM roastery_products').all<{ id: number; name: string }>()).results).map((p) => [p.id, p.name]),
  );
  const rows = b.lines!.map((x) => {
    const id = Number(x.product_id);
    if (!names.has(id)) fail(400, 'Unknown product.');
    return { product_id: id, required: num(x.required, `Forecast for ${names.get(id)}`), completed: num(x.completed, `Produced for ${names.get(id)}`) };
  });
  if (new Set(rows.map((x) => x.product_id)).size !== rows.length) fail(400, 'Each product can be sent once.');
  const before = (await c.env.DB.prepare('SELECT product_id, required, completed FROM roastery_b2b WHERE month = ?').bind(month).all<{ product_id: number; required: number | null; completed: number | null }>()).results;
  const was = new Map(before.map((x) => [x.product_id, x]));
  const changes = rows.filter((x) => (was.get(x.product_id)?.required ?? null) !== x.required || (was.get(x.product_id)?.completed ?? null) !== x.completed);
  if (changes.length) {
    const uid = c.get('user').id;
    await c.env.DB.batch(
      changes.map((x) =>
        x.required == null && x.completed == null
          ? c.env.DB.prepare('DELETE FROM roastery_b2b WHERE month = ? AND product_id = ?').bind(month, x.product_id)
          : c.env.DB.prepare(
              `INSERT INTO roastery_b2b (month, product_id, required, completed, updated_by) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (month, product_id) DO UPDATE SET required = excluded.required, completed = excluded.completed, updated_by = excluded.updated_by, updated_at = datetime('now')`,
            ).bind(month, x.product_id, x.required, x.completed, uid),
      ),
    );
    await log(c, 'update', 'B2B', null, {
      month,
      changes: changes.map((x) => {
        const w = was.get(x.product_id);
        return { product_id: x.product_id, item: names.get(x.product_id), before: { required: w?.required ?? null, completed: w?.completed ?? null }, after: { required: x.required, completed: x.completed } };
      }),
    });
  }
  return c.json({ saved: changes.length });
});

// ---------- overtime ----------
// Each line: one employee's extra hours on one day, and why.
const OT_COLS = 'o.id, o.name, o.employee_id, o.date, o.hours, o.reason, o.created_at, o.updated_at';
const otBody = (b: Record<string, unknown>) => {
  const d = date(b.date);
  if (d > saudiToday()) fail(400, 'The date is in the future.');
  const hours = num(b.hours, 'Hours', { allowNull: false });
  if (hours! <= 0 || hours! > 24) fail(400, 'Hours must be more than 0 and at most 24.');
  return { name: str(b.name, 'Name', 80), employee_id: str(b.employee_id, 'Employee ID', 40), date: d, hours: hours!, reason: str(b.reason, 'Reason', 300) };
};

r.get('/overtime', async (c) => {
  const month = monthParam(c.req.query('month'));
  const [lines, people] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT ${OT_COLS}, u.name AS created_by_name FROM roastery_overtime o LEFT JOIN users u ON u.id = o.created_by
       WHERE o.date BETWEEN ? AND ? ORDER BY o.date DESC, o.id DESC`,
    ).bind(`${month}-01`, `${month}-31`),
    // Everyone who has had overtime, so the form can fill the ID from the name
    // MAX() in the select list makes SQLite take name and employee_id from each person's latest line
    c.env.DB.prepare('SELECT name, employee_id, MAX(date) AS last FROM roastery_overtime GROUP BY UPPER(TRIM(employee_id)) ORDER BY last DESC'),
  ]);
  return c.json({ month, lines: lines.results, people: people.results });
});

r.post('/overtime', async (c) => {
  const o = otBody(await body(c));
  const row = await c.env.DB.prepare(
    'INSERT INTO roastery_overtime (name, employee_id, date, hours, reason, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
  )
    .bind(o.name, o.employee_id, o.date, o.hours, o.reason, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'overtime', row!.id, o);
  return c.json({ id: row!.id }, 201);
});

r.patch('/overtime/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${OT_COLS} FROM roastery_overtime o WHERE o.id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Overtime not found.');
  const o = otBody({ ...before, ...(await body(c)) });
  await c.env.DB.prepare(
    `UPDATE roastery_overtime SET name = ?, employee_id = ?, date = ?, hours = ?, reason = ?, updated_at = datetime('now') WHERE id = ?`,
  )
    .bind(o.name, o.employee_id, o.date, o.hours, o.reason, id)
    .run();
  await log(c, 'update', 'overtime', id, { before, after: o });
  return c.json({ ok: true });
});

r.delete('/overtime/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${OT_COLS} FROM roastery_overtime o WHERE o.id = ?`).bind(id).first();
  if (!before) return fail(404, 'Overtime not found.');
  await c.env.DB.prepare('DELETE FROM roastery_overtime WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'overtime', id, before);
  return c.json({ ok: true });
});

// ---------- gas ----------
// Each tank's gas in % full, read now and then, and the low level below which a tank shows as low.
const TANK_COLS = 'id, name, low_pct, active, sort_order';
const GAS_COLS = 'g.id, g.tank_id, g.date, g.pct, g.note, g.created_at, g.updated_at';
const pctOf = (v: unknown, field: string, allowNull = false) => {
  const n = num(v, field, { allowNull });
  if (n != null && n > 100) fail(400, `${field} can be at most 100%.`);
  return n;
};
const tankBody = (b: Record<string, unknown>) => ({ name: str(b.name, 'Tank name', 60), low_pct: pctOf(b.low_pct, 'Low level', true) });
const readingDate = (v: unknown) => {
  const d = date(v);
  if (d > saudiToday()) fail(400, 'The date is in the future.');
  return d;
};
const tankExists = async (c: any, id: unknown) => {
  const t = await c.env.DB.prepare('SELECT id, name FROM roastery_gas_tanks WHERE id = ?').bind(Number(id)).first();
  if (!t) fail(400, 'Choose a tank.');
  return t as { id: number; name: string };
};

r.get('/gas', async (c) => {
  const [tanks, readings] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT ${TANK_COLS} FROM roastery_gas_tanks ORDER BY sort_order, id`),
    c.env.DB.prepare(`SELECT ${GAS_COLS}, u.name AS created_by_name FROM roastery_gas g LEFT JOIN users u ON u.id = g.created_by ORDER BY g.date DESC, g.id DESC`),
  ]);
  return c.json({ tanks: tanks.results, readings: readings.results });
});

// One date, a % for each tank read that day.
r.post('/gas', async (c) => {
  const b = await body<{ date?: unknown; note?: unknown; readings?: any[] }>(c);
  const d = readingDate(b.date);
  const note = text(b.note, 300);
  if (!Array.isArray(b.readings) || !b.readings.length) fail(400, 'Enter the gas for at least one tank.');
  const seen = new Set<number>();
  const rows: { tank_id: number; tank: string; pct: number }[] = [];
  for (const x of b.readings!) {
    const t = await tankExists(c, x?.tank_id);
    if (seen.has(t.id)) fail(400, `${t.name} is entered twice.`);
    seen.add(t.id);
    rows.push({ tank_id: t.id, tank: t.name, pct: pctOf(x?.pct, `Gas in ${t.name}`)! });
  }
  const me = c.get('user').id;
  const res = await c.env.DB.batch(
    rows.map((x) => c.env.DB.prepare('INSERT INTO roastery_gas (tank_id, date, pct, note, created_by) VALUES (?, ?, ?, ?, ?) RETURNING id').bind(x.tank_id, d, x.pct, note, me)),
  );
  const ids = res.map((x) => (x.results[0] as { id: number }).id);
  for (const [i, x] of rows.entries()) await log(c, 'create', 'gas reading', ids[i], { date: d, tank: x.tank, pct: x.pct, note });
  return c.json({ ids }, 201);
});

r.patch('/gas/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${GAS_COLS} FROM roastery_gas g WHERE g.id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Reading not found.');
  const b = { ...before, ...(await body(c)) };
  const t = await tankExists(c, b.tank_id);
  const g = { tank_id: t.id, date: readingDate(b.date), pct: pctOf(b.pct, `Gas in ${t.name}`)!, note: text(b.note, 300) };
  await c.env.DB.prepare(`UPDATE roastery_gas SET tank_id = ?, date = ?, pct = ?, note = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(g.tank_id, g.date, g.pct, g.note, id)
    .run();
  await log(c, 'update', 'gas reading', id, { before, after: { ...g, tank: t.name } });
  return c.json({ ok: true });
});

r.delete('/gas/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${GAS_COLS} FROM roastery_gas g WHERE g.id = ?`).bind(id).first();
  if (!before) return fail(404, 'Reading not found.');
  await c.env.DB.prepare('DELETE FROM roastery_gas WHERE id = ?').bind(id).run();
  await log(c, 'delete', 'gas reading', id, before);
  return c.json({ ok: true });
});

r.post('/gas-tanks', async (c) => {
  const b = await body(c);
  const t = { ...tankBody(b), active: b.active === false ? 0 : 1 };
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO roastery_gas_tanks (name, low_pct, active, sort_order) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM roastery_gas_tanks)) RETURNING ${TANK_COLS}`,
    )
      .bind(t.name, t.low_pct, t.active)
      .first<{ id: number }>();
    await log(c, 'create', 'gas tank', row!.id, t);
    return c.json({ tank: row }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A tank with that name already exists.');
    throw e;
  }
});

r.patch('/gas-tanks/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const before = await c.env.DB.prepare(`SELECT ${TANK_COLS} FROM roastery_gas_tanks WHERE id = ?`).bind(id).first<any>();
  if (!before) return fail(404, 'Tank not found.');
  const b = await body(c);
  const t = { ...tankBody({ ...before, ...b }), active: (b.active ?? before.active) ? 1 : 0 };
  try {
    const row = await c.env.DB.prepare(`UPDATE roastery_gas_tanks SET name = ?, low_pct = ?, active = ? WHERE id = ? RETURNING ${TANK_COLS}`)
      .bind(t.name, t.low_pct, t.active, id)
      .first();
    await log(c, 'update', 'gas tank', id, { before, after: t });
    return c.json({ tank: row });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A tank with that name already exists.');
    throw e;
  }
});

export default r;
