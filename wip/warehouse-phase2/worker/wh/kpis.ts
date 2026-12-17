// Warehouse KPIs (the KPIs sheet): KPI definitions and one value per KPI per month.
// Mounted at /api/warehouse/kpis. Averages, % vs target and status come from kpis-calc.ts on the screen.
import { Hono } from 'hono';
import { body, fail, str, type AppEnv } from '../lib';
import { log, month, num, text, warehouseOnly } from './common';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

const UNITS = ['pct', 'number', 'sar'];
const DIRECTIONS = ['higher', 'lower'];
const FIELDS = ['category', 'goal', 'name', 'unit', 'target', 'direction', 'weight', 'sort_order', 'notes', 'active'] as const;

interface KpiRow { id: number; category: string; goal: string; name: string; unit: string; target: number; direction: string; weight: number; sort_order: number; notes: string; active: number }

const id = (v: string | undefined, field = 'KPI') => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(400, `${field} is not valid.`);
};

/** A full definition from the body, falling back to the current row for fields not sent. */
function readKpi(b: Record<string, unknown>, cur?: KpiRow) {
  const has = (k: string) => b[k] !== undefined || !cur;
  const k = {
    category: has('category') ? str(b.category, 'Category', 80) : cur!.category,
    goal: has('goal') ? text(b.goal, 200) : cur!.goal,
    name: has('name') ? str(b.name, 'KPI name', 120) : cur!.name,
    unit: has('unit') ? String(b.unit) : cur!.unit,
    target: has('target') ? num(b.target, 'Target') : cur!.target,
    direction: has('direction') ? String(b.direction) : cur!.direction,
    weight: has('weight') ? num(b.weight, 'Weight') : cur!.weight,
    sort_order: has('sort_order') ? num(b.sort_order ?? 0, 'Order', { min: 0, max: 10000 }) : cur!.sort_order,
    notes: has('notes') ? text(b.notes, 1000) : cur!.notes,
    active: has('active') ? (b.active === undefined || b.active ? 1 : 0) : cur!.active,
  };
  if (!UNITS.includes(k.unit)) fail(400, 'Unit must be %, number or SAR.');
  if (!DIRECTIONS.includes(k.direction)) fail(400, 'Choose higher is better or lower is better.');
  if (k.target == null) fail(400, 'Target is required.');
  if (k.weight == null || k.weight < 0 || k.weight > 1) fail(400, 'Weight must be between 0% and 100%.');
  if (!Number.isInteger(k.sort_order)) fail(400, 'Order must be a whole number.');
  return k as Omit<KpiRow, 'id'>;
}

/** The scorecard for a year: every KPI definition, that year's values, and the years that have values. */
r.get('/', async (c) => {
  const db = c.env.DB;
  const yq = c.req.query('year');
  if (yq !== undefined && !/^\d{4}$/.test(yq)) fail(400, 'Year must be YYYY.');
  const latest = await db.prepare('SELECT MAX(month) AS m FROM wh_kpi_values').first<{ m: string | null }>();
  const year = yq ?? latest?.m?.slice(0, 4) ?? String(new Date().getUTCFullYear());
  const [kpis, values, years] = await db.batch([
    db.prepare('SELECT * FROM wh_kpis ORDER BY sort_order, id'),
    db.prepare('SELECT kpi_id, month, value FROM wh_kpi_values WHERE month BETWEEN ? AND ? ORDER BY month').bind(`${year}-01`, `${year}-12`),
    db.prepare('SELECT DISTINCT substr(month, 1, 4) AS year FROM wh_kpi_values ORDER BY year'),
  ]);
  return c.json({
    year,
    latest: latest?.m ?? null,
    years: (years.results as { year: string }[]).map((y) => y.year),
    kpis: kpis.results,
    values: values.results,
  });
});

/** One month's value for one KPI; a blank value clears it. */
r.put('/values/:kpi/:month', async (c) => {
  const kpiId = id(c.req.param('kpi'));
  const m = month(c.req.param('month'));
  const b = await body(c);
  const value = num(b.value, 'Value');
  const db = c.env.DB;
  const kpi = await db.prepare('SELECT id, name, active FROM wh_kpis WHERE id = ?').bind(kpiId).first<{ id: number; name: string; active: number }>();
  if (!kpi) return fail(404, 'KPI not found.');
  if (!kpi.active) fail(400, 'This KPI was removed. Put it back before entering values.');
  const old = await db.prepare('SELECT value FROM wh_kpi_values WHERE kpi_id = ? AND month = ?').bind(kpiId, m).first<{ value: number }>();
  const before = old?.value ?? null;
  if (before === value) return c.json({ value });
  if (value == null) await db.prepare('DELETE FROM wh_kpi_values WHERE kpi_id = ? AND month = ?').bind(kpiId, m).run();
  else
    await db
      .prepare(
        `INSERT INTO wh_kpi_values (kpi_id, month, value, updated_by) VALUES (?, ?, ?, ?)
         ON CONFLICT (kpi_id, month) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`,
      )
      .bind(kpiId, m, value, c.get('user').id)
      .run();
  await log(c, value == null ? 'delete' : before == null ? 'create' : 'update', 'kpi_value', kpiId, { kpi: kpi.name, month: m, old: before, new: value });
  return c.json({ value });
});

r.post('/defs', async (c) => {
  const k = readKpi(await body(c));
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO wh_kpis (category, goal, name, unit, target, direction, weight, sort_order, notes, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
      .bind(k.category, k.goal, k.name, k.unit, k.target, k.direction, k.weight, k.sort_order, k.notes, k.active)
      .first<KpiRow>();
    await log(c, 'create', 'kpi', row!.id, k);
    return c.json({ kpi: row }, 201);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A KPI with this name already exists.');
    throw e;
  }
});

/** Edit a definition, or remove (active false) / put back (active true). Values are kept either way. */
r.patch('/defs/:id', async (c) => {
  const kpiId = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_kpis WHERE id = ?').bind(kpiId).first<KpiRow>();
  if (!cur) return fail(404, 'KPI not found.');
  const k = readKpi(await body(c), cur);
  const changes: Record<string, { old: unknown; new: unknown }> = {};
  for (const f of FIELDS) if (cur[f] !== k[f]) changes[f] = { old: cur[f], new: k[f] };
  if (!Object.keys(changes).length) return c.json({ kpi: cur });
  try {
    const row = await c.env.DB.prepare(
      `UPDATE wh_kpis SET category = ?, goal = ?, name = ?, unit = ?, target = ?, direction = ?, weight = ?, sort_order = ?, notes = ?, active = ?
       WHERE id = ? RETURNING *`,
    )
      .bind(k.category, k.goal, k.name, k.unit, k.target, k.direction, k.weight, k.sort_order, k.notes, k.active, kpiId)
      .first<KpiRow>();
    const action = 'active' in changes ? (k.active ? 'restore' : 'remove') : 'update';
    await log(c, action, 'kpi', kpiId, { name: k.name, changes });
    return c.json({ kpi: row });
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'A KPI with this name already exists.');
    throw e;
  }
});

export default r;
