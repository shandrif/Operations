import { Hono, type Next } from 'hono';
import { audit, body, fail, requireAuth, type AppEnv, type Ctx } from './lib';
import { buildLines, inMugReport, mugReport, mugSet, whOf, type OnhandRow } from './inventory-calc';

const r = new Hono<AppEnv>();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Admin, or the manager of the Inventory department. Anyone else sees nothing.
r.use('*', requireAuth, async (c: Ctx, next: Next) => {
  const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'inventory'").first<{ id: number }>();
  const u = c.get('user');
  if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
  c.set('deptId', dept.id);
  await next();
});

interface Upload {
  id: number;
  stock_date: string;
  file_name: string;
  line_count: number;
  skipped: number;
  uploaded_at: string;
  uploaded_by_name: string | null;
}

// ---------- stock on hand ----------

r.get('/stock', async (c) => {
  const db = c.env.DB;
  const upload = await db
    .prepare('SELECT u.*, us.name AS uploaded_by_name FROM inv_onhand_uploads u LEFT JOIN users us ON us.id = u.uploaded_by ORDER BY u.id DESC LIMIT 1')
    .first<Upload>();
  const [base, excluded, names, moves, onhand] = await db.batch<Record<string, string | number>>([
    db.prepare('SELECT warehouse AS w, item AS i, name AS n, uom AS u FROM inv_base_lines'),
    db.prepare('SELECT warehouse, item FROM inv_excluded'),
    db.prepare('SELECT item, name FROM inv_item_names'),
    // The first day each line moved, with the name and unit Oracle gave it that day.
    db.prepare('SELECT warehouse AS w, item AS i, name, uom, MIN(date) AS d FROM inv_moves GROUP BY warehouse, item ORDER BY d, warehouse, item'),
    db.prepare('SELECT warehouse, item, subinventory, quantity, description, uom FROM inv_onhand WHERE upload_id = ?').bind(upload?.id ?? 0),
  ]);
  const rows = new Map<string, OnhandRow>();
  for (const o of onhand.results) {
    const k = `${o.warehouse}|${o.item}`;
    const row = rows.get(k) ?? { w: String(o.warehouse), i: String(o.item), desc: String(o.description), uom: String(o.uom), subs: {} };
    row.subs[String(o.subinventory)] = Number(o.quantity);
    rows.set(k, row);
  }
  const baseLines = base.results as unknown as { w: string; i: string; n: string; u: string }[];
  const moveLines = moves.results as unknown as { w: string; i: string; name: string; uom: string }[];
  const mugs = mugSet([
    ...baseLines.map((l) => [l.i, l.n] as [string, string]),
    ...(names.results as unknown as { item: string; name: string }[]).map((n) => [n.item, n.name] as [string, string]),
    ...moveLines.map((m) => [m.i, m.name] as [string, string]),
    ...[...rows.values()].map((o) => [o.i, o.desc] as [string, string]),
  ]);
  const lines = buildLines({
    base: baseLines,
    excluded: excluded.results.map((e) => `${e.warehouse}|${e.item}`),
    moves: moveLines,
    onhand: upload ? [...rows.values()] : null,
    mugs,
  });
  return c.json({
    upload: upload ?? null,
    lines: lines.map((l) => ({ ...l, mug: inMugReport(mugs, l.i) })),
    mugs: mugReport(lines, mugs),
  });
});

// ---------- On Hand report upload ----------

const MAX_ROWS = 100_000;
type Cell = string | number | null;

/**
 * Oracle's On Hand report, read in the browser into rows by header (lower case). Same reading as the artifact:
 * Inventory Organization, Item, Item Description, Item Primary Unit of Measure, Subinventory, and Quantity
 * (or On-Hand Quantity). Rows of other organisations are skipped.
 */
r.post('/onhand', async (c) => {
  const b = await body<{ stock_date?: string; file_name?: string; columns?: string[]; rows?: Cell[][] }>(c);
  const stockDate = String(b.stock_date ?? '');
  if (!DATE.test(stockDate) || new Date(`${stockDate}T00:00:00Z`).toISOString().slice(0, 10) !== stockDate) fail(400, 'Stock date must be YYYY-MM-DD.');
  const cols = Array.isArray(b.columns) ? b.columns.map((x) => String(x ?? '').trim().toLowerCase()) : [];
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) fail(400, 'The file has no rows.');
  if (rows.length > MAX_ROWS) fail(400, `The file has more than ${MAX_ROWS.toLocaleString('en-US')} rows.`);
  const qtyCol = cols.includes('quantity') ? 'quantity' : 'on-hand quantity';
  const missing = ['inventory organization', 'item', qtyCol].filter((k) => !cols.includes(k));
  if (missing.length) fail(400, `Missing columns: ${missing.join(', ')}. Upload the On Hand report as Oracle exports it.`);
  const at = (k: string) => cols.indexOf(k);
  const [cOrg, cItem, cQty, cDesc, cUom, cSub] = ['inventory organization', 'item', qtyCol, 'item description', 'item primary unit of measure', 'subinventory'].map(at);

  const g = new Map<string, { w: string; i: string; desc: string; uom: string; nosub: number; subs: Map<string, number> }>();
  let skipped = 0;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const w = whOf(String(row[cOrg] ?? ''));
    const i = String(row[cItem] ?? '').trim();
    if (!w || !i) {
      skipped++;
      continue;
    }
    const k = `${w}|${i}`;
    const v = g.get(k) ?? { w, i, desc: String((cDesc >= 0 && row[cDesc]) || ''), uom: String((cUom >= 0 && row[cUom]) || ''), nosub: 0, subs: new Map() };
    const sub = cSub >= 0 ? String(row[cSub] ?? '').trim().toUpperCase() : '';
    const q = +(row[cQty] ?? 0) || 0;
    if (sub) v.subs.set(sub, (v.subs.get(sub) ?? 0) + q);
    else v.nosub += q;
    g.set(k, v);
  }
  if (!g.size) fail(400, 'No rows for our 9 warehouses were found in the file.');

  // One batch is one transaction: the upload and all its rows are saved together, or nothing is.
  const db = c.env.DB;
  const ID = '(SELECT MAX(id) FROM inv_onhand_uploads)';
  const vals: (string | number)[][] = [];
  for (const v of g.values()) {
    // Quantity with no subinventory is kept to 2 decimals, as the artifact stores it.
    if (v.nosub || !v.subs.size) vals.push([v.w, v.i, '', Math.round(v.nosub * 100) / 100, v.desc, v.uom]);
    for (const [sub, q] of v.subs) vals.push([v.w, v.i, sub, q, v.desc, v.uom]);
  }
  const stmts: D1PreparedStatement[] = [
    db
      .prepare('INSERT INTO inv_onhand_uploads (stock_date, file_name, line_count, skipped, uploaded_by) VALUES (?, ?, ?, ?, ?)')
      .bind(stockDate, String(b.file_name ?? '').slice(0, 200), g.size, skipped, c.get('user').id),
  ];
  const PER = 15; // 6 values a row; D1 allows 100 bound values a statement
  for (let k = 0; k < vals.length; k += PER) {
    const chunk = vals.slice(k, k + PER);
    stmts.push(
      db
        .prepare(`INSERT INTO inv_onhand (upload_id, warehouse, item, subinventory, quantity, description, uom) VALUES ${chunk.map(() => `(${ID}, ?, ?, ?, ?, ?, ?)`).join(', ')}`)
        .bind(...chunk.flat()),
    );
  }
  await db.batch(stmts);
  const id = (await db.prepare(`SELECT ${ID} AS id`).first<{ id: number }>())!.id;
  await audit(c, 'upload', 'inventory_onhand', id, c.get('deptId'), { stock_date: stockDate, file: b.file_name ?? '', lines: g.size, skipped });
  return c.json({ id, lines: g.size, skipped });
});

r.get('/uploads', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT u.*, us.name AS uploaded_by_name FROM inv_onhand_uploads u LEFT JOIN users us ON us.id = u.uploaded_by ORDER BY u.id DESC LIMIT 30',
  ).all<Upload>();
  return c.json({ uploads: results });
});

export default r;
