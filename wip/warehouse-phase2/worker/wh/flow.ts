// Warehouse daily IN & OUT (monthly averages, staffing) and capacity & utilization (weekly pallets).
// Mounted at /api/warehouse/flow. Net, totals, cartons per hour, utilization and spare come from flow-calc.ts.
import { Hono } from 'hono';
import { body, fail, str, type AppEnv } from '../lib';
import { log, month, num, text, warehouseOnly } from './common';
import { REGIONS, isSunday } from './flow-calc';
import { weekStart } from '../roastery-calc';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

interface WarehouseRow {
  id: number; name: string; region: string; sort_order: number; counts_mugs: number; ships: number;
  area_m2: number | null; capacity_pallets: number | null; in_capacity: number; in_flow: number;
}
const FLOW_FIELDS = ['served_branches', 'daily_deliveries', 'out_cartons', 'in_cartons', 'out_pallets', 'in_pallets', 'cartons_pct', 'pallets_pct', 'note'] as const;
const STAFF_FIELDS = ['wh_workers', 'helpers', 'shift_hours', 'receiving_hours', 'picking_hours', 'target_cph', 'cartons_pct_total', 'pallets_pct_total'] as const;
const WH_COLS = 'id, name, region, sort_order, counts_mugs, ships, area_m2, capacity_pallets, in_capacity, in_flow';

const id = (v: string | undefined) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(400, 'Warehouse is not valid.');
};
const whole = (v: unknown, field: string) => {
  const n = num(v, field, { min: 0 });
  if (n != null && !Number.isInteger(n)) fail(400, `${field} must be a whole number.`);
  return n;
};
const week = (v: unknown) => (typeof v === 'string' && isSunday(v) ? v : fail(400, 'Week must be the Sunday that starts it, as YYYY-MM-DD.'));
const flag = (v: unknown, field: string) => {
  if (typeof v !== 'boolean' && v !== 0 && v !== 1) fail(400, `${field} must be yes or no.`);
  return v ? 1 : 0;
};
const findWarehouse = async (c: { env: AppEnv['Bindings'] }, wid: number) =>
  (await c.env.DB.prepare(`SELECT ${WH_COLS} FROM wh_warehouses WHERE id = ?`).bind(wid).first<WarehouseRow>()) ?? fail(404, 'Warehouse not found.');

/** Old and new value of every field that changed. */
function diff<T extends Record<string, unknown>>(fields: readonly (keyof T & string)[], cur: Partial<T> | null, next: T) {
  const changes: Record<string, { old: unknown; new: unknown }> = {};
  for (const f of fields) if ((cur?.[f] ?? null) !== (next[f] ?? null)) changes[f] = { old: cur?.[f] ?? null, new: next[f] ?? null };
  return changes;
}

// ---------- warehouses: area and capacity master, and which report lists them ----------

r.get('/warehouses', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${WH_COLS} FROM wh_warehouses ORDER BY sort_order, id`).all<WarehouseRow>();
  return c.json({ warehouses: results });
});

r.post('/warehouses', async (c) => {
  const b = await body(c);
  const name = str(b.name, 'Warehouse name', 80);
  const region = String(b.region ?? '');
  if (!REGIONS.includes(region)) fail(400, `Region must be one of ${REGIONS.join(', ')}.`);
  const w = {
    name,
    region,
    area_m2: num(b.area_m2, 'Area', { min: 0 }),
    capacity_pallets: whole(b.capacity_pallets, 'Capacity'),
    in_capacity: flag(b.in_capacity ?? false, 'Capacity report'),
    in_flow: flag(b.in_flow ?? false, 'IN & OUT report'),
  };
  const db = c.env.DB;
  const top = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM wh_warehouses').first<{ n: number }>();
  try {
    const row = await db
      .prepare(
        `INSERT INTO wh_warehouses (name, region, counts_mugs, ships, sort_order, area_m2, capacity_pallets, in_capacity, in_flow)
         VALUES (?, ?, 0, 0, ?, ?, ?, ?, ?) RETURNING ${WH_COLS}`,
      )
      .bind(w.name, w.region, top!.n, w.area_m2, w.capacity_pallets, w.in_capacity, w.in_flow)
      .first<WarehouseRow>();
    await log(c, 'create', 'warehouse', row!.id, w);
    return c.json({ warehouse: row }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A warehouse with this name already exists.');
    throw e;
  }
});

/** Change area, capacity or which reports list the warehouse. Fields not sent stay as they are. */
r.patch('/warehouses/:id', async (c) => {
  const wid = id(c.req.param('id'));
  const cur = await findWarehouse(c, wid);
  const b = await body(c);
  const next = {
    area_m2: b.area_m2 !== undefined ? num(b.area_m2, 'Area', { min: 0 }) : cur.area_m2,
    capacity_pallets: b.capacity_pallets !== undefined ? whole(b.capacity_pallets, 'Capacity') : cur.capacity_pallets,
    in_capacity: b.in_capacity !== undefined ? flag(b.in_capacity, 'Capacity report') : cur.in_capacity,
    in_flow: b.in_flow !== undefined ? flag(b.in_flow, 'IN & OUT report') : cur.in_flow,
  };
  const changes = diff(['area_m2', 'capacity_pallets', 'in_capacity', 'in_flow'], cur, next);
  if (!Object.keys(changes).length) return c.json({ warehouse: cur });
  const row = await c.env.DB.prepare(
    `UPDATE wh_warehouses SET area_m2 = ?, capacity_pallets = ?, in_capacity = ?, in_flow = ? WHERE id = ? RETURNING ${WH_COLS}`,
  )
    .bind(next.area_m2, next.capacity_pallets, next.in_capacity, next.in_flow, wid)
    .first<WarehouseRow>();
  await log(c, 'update', 'warehouse', wid, { name: cur.name, changes });
  return c.json({ warehouse: row });
});

// ---------- capacity & utilization: actual pallets per warehouse per week ----------

/** One week (default: the latest week with stock entered): the warehouses on the report and their stock. */
r.get('/capacity', async (c) => {
  const db = c.env.DB;
  const q = c.req.query('week');
  const latest = await db.prepare('SELECT MAX(week) AS w FROM wh_capacity_weekly').first<{ w: string | null }>();
  const wk = q !== undefined ? week(q) : latest?.w ?? weekStart(new Date().toISOString().slice(0, 10));
  const [warehouses, rows, weeks] = await db.batch([
    db.prepare(`SELECT ${WH_COLS} FROM wh_warehouses WHERE in_capacity = 1 OR id IN (SELECT warehouse_id FROM wh_capacity_weekly WHERE week = ?) ORDER BY sort_order, id`).bind(wk),
    db.prepare('SELECT warehouse_id, stock_pallets, capacity_pallets, updated_at FROM wh_capacity_weekly WHERE week = ?').bind(wk),
    db.prepare('SELECT DISTINCT week FROM wh_capacity_weekly ORDER BY week'),
  ]);
  return c.json({ week: wk, latest: latest?.w ?? null, weeks: (weeks.results as { week: string }[]).map((w) => w.week), warehouses: warehouses.results, rows: rows.results });
});

/** A warehouse's stock for a week, with its capacity at the time copied in; a blank stock clears it. */
r.put('/capacity/:week/:warehouse', async (c) => {
  const wk = week(c.req.param('week'));
  const wid = id(c.req.param('warehouse'));
  const stock = whole((await body(c)).stock_pallets, 'Actual stock');
  const w = await findWarehouse(c, wid);
  const db = c.env.DB;
  const old = await db
    .prepare('SELECT stock_pallets, capacity_pallets FROM wh_capacity_weekly WHERE week = ? AND warehouse_id = ?')
    .bind(wk, wid)
    .first<{ stock_pallets: number; capacity_pallets: number | null }>();
  if (stock == null) {
    if (!old) return c.json({ row: null });
    await db.prepare('DELETE FROM wh_capacity_weekly WHERE week = ? AND warehouse_id = ?').bind(wk, wid).run();
    await log(c, 'delete', 'capacity_week', wid, { warehouse: w.name, week: wk, old: old.stock_pallets, new: null });
    return c.json({ row: null });
  }
  if (old && old.stock_pallets === stock && old.capacity_pallets === w.capacity_pallets) return c.json({ row: { warehouse_id: wid, ...old } });
  await db
    .prepare(
      `INSERT INTO wh_capacity_weekly (week, warehouse_id, stock_pallets, capacity_pallets, updated_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (week, warehouse_id) DO UPDATE SET stock_pallets = excluded.stock_pallets, capacity_pallets = excluded.capacity_pallets,
       updated_by = excluded.updated_by, updated_at = datetime('now')`,
    )
    .bind(wk, wid, stock, w.capacity_pallets, c.get('user').id)
    .run();
  await log(c, old ? 'update' : 'create', 'capacity_week', wid, {
    warehouse: w.name, week: wk, old: old?.stock_pallets ?? null, new: stock,
    ...(old && old.capacity_pallets !== w.capacity_pallets ? { capacity: { old: old.capacity_pallets, new: w.capacity_pallets } } : {}),
  });
  return c.json({ row: { warehouse_id: wid, stock_pallets: stock, capacity_pallets: w.capacity_pallets } });
});

// ---------- daily IN & OUT: monthly averages per warehouse, and staffing ----------

/** One month (default: the latest with data): warehouses, their rows, and the staffing in force (the latest up to that month). */
r.get('/inout', async (c) => {
  const db = c.env.DB;
  const q = c.req.query('month');
  const latest = await db.prepare('SELECT MAX(month) AS m FROM wh_flow_monthly').first<{ m: string | null }>();
  const m = q !== undefined ? month(q) : latest?.m ?? new Date().toISOString().slice(0, 7);
  const [warehouses, rows, months, staffing] = await db.batch([
    db.prepare(`SELECT ${WH_COLS} FROM wh_warehouses WHERE in_flow = 1 OR id IN (SELECT warehouse_id FROM wh_flow_monthly WHERE month = ?) ORDER BY sort_order, id`).bind(m),
    db.prepare('SELECT * FROM wh_flow_monthly WHERE month = ?').bind(m),
    db.prepare('SELECT DISTINCT month FROM wh_flow_monthly ORDER BY month'),
    db.prepare('SELECT * FROM wh_flow_staffing WHERE month <= ? ORDER BY month DESC LIMIT 1').bind(m),
  ]);
  const s = (staffing.results[0] ?? null) as Record<string, unknown> | null;
  // Staffing carries forward from an earlier month; the typed totals-row % belong to their own month only.
  const staff = s && s.month !== m ? { ...s, cartons_pct_total: null, pallets_pct_total: null } : s;
  return c.json({ month: m, latest: latest?.m ?? null, months: (months.results as { month: string }[]).map((x) => x.month), warehouses: warehouses.results, rows: rows.results, staffing: staff });
});

/** A warehouse's month. Every field is sent; all blank clears the row. */
r.put('/inout/:month/:warehouse', async (c) => {
  const m = month(c.req.param('month'));
  const wid = id(c.req.param('warehouse'));
  const b = await body(c);
  const next = {
    served_branches: whole(b.served_branches, 'Served branches'),
    daily_deliveries: num(b.daily_deliveries, 'Daily deliveries', { min: 0 }),
    out_cartons: num(b.out_cartons, 'OUT cartons', { min: 0 }),
    in_cartons: num(b.in_cartons, 'IN cartons', { min: 0 }),
    out_pallets: num(b.out_pallets, 'OUT pallets', { min: 0 }),
    in_pallets: num(b.in_pallets, 'IN pallets', { min: 0 }),
    cartons_pct: num(b.cartons_pct, 'Cartons %', { min: 0 }),
    pallets_pct: num(b.pallets_pct, 'Pallets %', { min: 0 }),
    note: text(b.note, 200),
  };
  const w = await findWarehouse(c, wid);
  const db = c.env.DB;
  const cur = await db.prepare('SELECT * FROM wh_flow_monthly WHERE month = ? AND warehouse_id = ?').bind(m, wid).first<typeof next>();
  const empty = FLOW_FIELDS.every((f) => next[f] == null || next[f] === '');
  if (empty) {
    if (!cur) return c.json({ row: null });
    await db.prepare('DELETE FROM wh_flow_monthly WHERE month = ? AND warehouse_id = ?').bind(m, wid).run();
    await log(c, 'delete', 'flow_month', wid, { warehouse: w.name, month: m, old: cur });
    return c.json({ row: null });
  }
  const changes = diff(FLOW_FIELDS, cur, next);
  if (cur && !Object.keys(changes).length) return c.json({ row: cur });
  const row = await db
    .prepare(
      `INSERT INTO wh_flow_monthly (month, warehouse_id, ${FLOW_FIELDS.join(', ')}, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (month, warehouse_id) DO UPDATE SET ${FLOW_FIELDS.map((f) => `${f} = excluded.${f}`).join(', ')},
       updated_by = excluded.updated_by, updated_at = datetime('now') RETURNING *`,
    )
    .bind(m, wid, ...FLOW_FIELDS.map((f) => next[f]), c.get('user').id)
    .first();
  await log(c, cur ? 'update' : 'create', 'flow_month', wid, { warehouse: w.name, month: m, changes });
  return c.json({ row });
});

/** The month's staffing. Every field is sent. */
r.put('/staffing/:month', async (c) => {
  const m = month(c.req.param('month'));
  const b = await body(c);
  const req = (v: unknown, field: string, max = 1e6) => num(v, field, { min: 0, max }) ?? fail(400, `${field} is required.`);
  const next = {
    wh_workers: whole(b.wh_workers, 'Warehouse workers') ?? fail(400, 'Warehouse workers is required.'),
    helpers: whole(b.helpers, 'Delivery helpers') ?? fail(400, 'Delivery helpers is required.'),
    shift_hours: req(b.shift_hours, 'Productive hours a shift', 24),
    receiving_hours: req(b.receiving_hours, 'Receiving hours', 24),
    picking_hours: req(b.picking_hours, 'Picking hours', 24),
    target_cph: req(b.target_cph, 'Target cartons per hour'),
    cartons_pct_total: num(b.cartons_pct_total, 'Total cartons %', { min: 0 }),
    pallets_pct_total: num(b.pallets_pct_total, 'Total pallets %', { min: 0 }),
  };
  const db = c.env.DB;
  const cur = await db.prepare('SELECT * FROM wh_flow_staffing WHERE month = ?').bind(m).first<typeof next>();
  const changes = diff(STAFF_FIELDS, cur, next);
  if (cur && !Object.keys(changes).length) return c.json({ staffing: cur });
  const row = await db
    .prepare(
      `INSERT INTO wh_flow_staffing (month, ${STAFF_FIELDS.join(', ')}, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (month) DO UPDATE SET ${STAFF_FIELDS.map((f) => `${f} = excluded.${f}`).join(', ')},
       updated_by = excluded.updated_by, updated_at = datetime('now') RETURNING *`,
    )
    .bind(m, ...STAFF_FIELDS.map((f) => next[f]), c.get('user').id)
    .first();
  await log(c, cur ? 'update' : 'create', 'flow_staffing', null, { month: m, changes });
  return c.json({ staffing: row });
});

export default r;
