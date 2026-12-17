// Warehouse month-end inventory count ('Inventory Count ') and its ABC view ('Items Classification').
// Mounted at /api/warehouse/inventory. Values, totals, shares and classes come from inventory-calc.ts.
import { Hono } from 'hono';
import { body, fail, type AppEnv } from '../lib';
import { log, month, warehouseOnly } from './common';
import { MAX_ITEMS, checkItem, countTotals, type CountItem } from './inventory-calc';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

type DB = D1Database;
interface Location { id: number; name: string; sort_order: number }
interface ItemRow { id: number; code: string; name: string; unit: string; avg_cost: number }

const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const round2 = (n: number) => Math.round(n * 100) / 100;

const locations = async (db: DB) =>
  (await db.prepare('SELECT id, name, sort_order FROM wh_count_locations ORDER BY sort_order, id').all<Location>()).results;

/** A month's items with their cost and qty per location (in the locations' order). */
async function monthItems(db: DB, m: string, locs: Location[]) {
  const [items, counts] = await db.batch([
    db.prepare('SELECT i.id, i.code, i.name, i.unit, c.avg_cost FROM wh_inv_costs c JOIN wh_items i ON i.id = c.item_id WHERE c.month = ? ORDER BY i.code').bind(m),
    db.prepare('SELECT item_id, location_id, qty FROM wh_inv_counts WHERE month = ?').bind(m),
  ]);
  const at = new Map(locs.map((l, k) => [l.id, k]));
  const byItem = new Map((items.results as ItemRow[]).map((i) => [i.id, { ...i, qty: locs.map(() => 0) }]));
  for (const c of counts.results as { item_id: number; location_id: number; qty: number }[]) {
    const it = byItem.get(c.item_id);
    const k = at.get(c.location_id);
    if (it && k != null) it.qty[k] = c.qty;
  }
  return [...byItem.values()];
}

/** What the activity log keeps about a whole month: items, total and value per location. */
function summary(items: CountItem[], locs: Location[]) {
  const t = countTotals(items, locs.length);
  return {
    items: items.length,
    total_value: round2(t.total),
    by_location: Object.fromEntries(locs.map((l, k) => [l.name, round2(t.location_values[k])])),
  };
}

/** One month (default: the latest counted): locations, items with cost and qty, and the months that have a count. */
r.get('/count', async (c) => {
  const db = c.env.DB;
  const q = c.req.query('month');
  const latest = await db.prepare('SELECT MAX(month) AS m FROM wh_inv_costs').first<{ m: string | null }>();
  const m = q !== undefined ? month(q) : latest?.m ?? new Date().toISOString().slice(0, 7);
  const locs = await locations(db);
  const [items, months] = await Promise.all([
    monthItems(db, m, locs),
    db.prepare('SELECT DISTINCT month FROM wh_inv_costs ORDER BY month').all<{ month: string }>(),
  ]);
  return c.json({ month: m, latest: latest?.m ?? null, months: months.results.map((x) => x.month), locations: locs, items });
});

/**
 * Save a whole month from an upload: { items: [{ code, name, unit, avg_cost, qty: [one per location] }] }.
 * Replaces anything already saved for the month. New codes join the item list; names and units follow the upload.
 */
r.post('/count/:month', async (c) => {
  const m = month(c.req.param('month'));
  const b = await body<{ items?: unknown }>(c);
  if (!Array.isArray(b.items) || !b.items.length) fail(400, 'The upload has no items.');
  const raw = b.items as Record<string, unknown>[];
  if (raw.length > MAX_ITEMS) fail(400, `An upload can hold at most ${MAX_ITEMS} items.`);
  const db = c.env.DB;
  const locs = await locations(db);

  const items: CountItem[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  raw.forEach((x, i) => {
    const res = checkItem(x ?? {}, locs.length);
    if (res.error) errors.push(`Line ${i + 1}: ${res.error}`);
    else if (seen.has(res.item!.code)) errors.push(`Line ${i + 1}: ${res.item!.code} is listed twice.`);
    else {
      seen.add(res.item!.code);
      items.push(res.item!);
    }
  });
  if (errors.length) fail(400, `${errors.length} line${errors.length === 1 ? ' has' : 's have'} a problem. ${errors.slice(0, 5).join(' ')}`);

  // Item master before the upload, to log what it adds or changes.
  const before = new Map(
    (await db.prepare('SELECT id, code, name, unit FROM wh_items').all<ItemRow>()).results.map((i) => [i.code, i]),
  );
  const added = items.filter((i) => !before.has(i.code)).map((i) => i.code);
  const changed = items
    .filter((i) => before.has(i.code) && (before.get(i.code)!.name !== i.name || before.get(i.code)!.unit !== i.unit))
    .map((i) => ({ code: i.code, old: { name: before.get(i.code)!.name, unit: before.get(i.code)!.unit }, new: { name: i.name, unit: i.unit } }));
  const old = await monthItems(db, m, locs);

  // Rows go in as one JSON value a statement (read with json_each), so a 500-item month is a handful of statements.
  const user = c.get('user').id;
  const counts = items.flatMap((i) => locs.flatMap((l, k) => (i.qty[k] > 0 ? [{ c: i.code, l: l.id, q: i.qty[k] }] : [])));
  const json = <T>(xs: T[]) => chunks(xs, 500).map((part) => JSON.stringify(part));
  const stmts: D1PreparedStatement[] = [
    ...json(items.map((i) => ({ c: i.code, n: i.name, u: i.unit }))).map((j) =>
      db
        .prepare(
          `INSERT INTO wh_items (code, name, unit)
           SELECT json_extract(value, '$.c'), json_extract(value, '$.n'), json_extract(value, '$.u') FROM json_each(?) WHERE true
           ON CONFLICT (code) DO UPDATE SET name = excluded.name, unit = excluded.unit`,
        )
        .bind(j),
    ),
    db.prepare('DELETE FROM wh_inv_counts WHERE month = ?').bind(m),
    db.prepare('DELETE FROM wh_inv_costs WHERE month = ?').bind(m),
    ...json(items.map((i) => ({ c: i.code, a: i.avg_cost }))).map((j) =>
      db
        .prepare(
          `INSERT INTO wh_inv_costs (month, item_id, avg_cost, updated_by)
           SELECT ?, i.id, json_extract(j.value, '$.a'), ? FROM json_each(?) j JOIN wh_items i ON i.code = json_extract(j.value, '$.c')`,
        )
        .bind(m, user, j),
    ),
    ...json(counts).map((j) =>
      db
        .prepare(
          `INSERT INTO wh_inv_counts (month, item_id, location_id, qty)
           SELECT ?, i.id, json_extract(j.value, '$.l'), json_extract(j.value, '$.q') FROM json_each(?) j JOIN wh_items i ON i.code = json_extract(j.value, '$.c')`,
        )
        .bind(m, j),
    ),
  ];
  await db.batch(stmts); // one transaction: the month is saved whole or not at all

  const now = summary(items, locs);
  await log(c, old.length ? 'replace' : 'create', 'inventory_count', null, {
    month: m,
    ...now,
    quantities: counts.length,
    new_items: added.length ? added : undefined,
    item_changes: changed.length ? changed : undefined,
    ...(old.length ? { old: summary(old, locs) } : {}),
  });
  return c.json({ month: m, ...now }, old.length ? 200 : 201);
});

/** One item's cost and qty per location in a month: { avg_cost, qty: [one per location] }. Adds it to the month if missing. */
r.put('/count/:month/items/:id', async (c) => {
  const m = month(c.req.param('month'));
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) fail(400, 'Item is not valid.');
  const db = c.env.DB;
  const item = (await db.prepare('SELECT id, code, name, unit FROM wh_items WHERE id = ?').bind(id).first<ItemRow>()) ?? fail(404, 'Item not found.');
  const b = await body(c);
  const locs = await locations(db);
  const res = checkItem({ code: item.code, name: item.name, unit: item.unit, avg_cost: b.avg_cost, qty: b.qty }, locs.length);
  if (res.error) fail(400, res.error);
  const next = res.item!;
  const cur = (await monthItems(db, m, locs)).find((i) => i.id === id) ?? null;

  const changes: Record<string, { old: number | null; new: number }> = {};
  if ((cur?.avg_cost ?? null) !== next.avg_cost) changes['Average cost'] = { old: cur?.avg_cost ?? null, new: next.avg_cost };
  locs.forEach((l, k) => {
    if ((cur?.qty[k] ?? null) !== next.qty[k]) changes[l.name] = { old: cur?.qty[k] ?? null, new: next.qty[k] };
  });
  if (cur && !Object.keys(changes).length) return c.json({ item: cur });

  await db.batch([
    db
      .prepare(
        `INSERT INTO wh_inv_costs (month, item_id, avg_cost, updated_by) VALUES (?, ?, ?, ?)
         ON CONFLICT (month, item_id) DO UPDATE SET avg_cost = excluded.avg_cost, updated_by = excluded.updated_by, updated_at = datetime('now')`,
      )
      .bind(m, id, next.avg_cost, c.get('user').id),
    db.prepare('DELETE FROM wh_inv_counts WHERE month = ? AND item_id = ?').bind(m, id),
    ...locs.flatMap((l, k) =>
      next.qty[k] > 0 ? [db.prepare('INSERT INTO wh_inv_counts (month, item_id, location_id, qty) VALUES (?, ?, ?, ?)').bind(m, id, l.id, next.qty[k])] : [],
    ),
  ]);
  await log(c, cur ? 'update' : 'create', 'inventory_item', id, { month: m, code: item.code, name: item.name, changes });
  return c.json({ item: { ...item, avg_cost: next.avg_cost, qty: next.qty } });
});

/** Remove a month's count, for an upload saved under the wrong month. */
r.delete('/count/:month', async (c) => {
  const m = month(c.req.param('month'));
  const db = c.env.DB;
  const locs = await locations(db);
  const old = await monthItems(db, m, locs);
  if (!old.length) fail(404, 'No count is saved for this month.');
  await db.batch([db.prepare('DELETE FROM wh_inv_counts WHERE month = ?').bind(m), db.prepare('DELETE FROM wh_inv_costs WHERE month = ?').bind(m)]);
  await log(c, 'delete', 'inventory_count', null, { month: m, old: summary(old, locs) });
  return c.json({ ok: true });
});

export default r;
