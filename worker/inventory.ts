import { Hono, type Next } from 'hono';
import { audit, body, fail, requireAuth, type AppEnv, type Ctx } from './lib';
import { syncBeanStock } from './bean-soh';
import { checkLowStock, warehouseAlert } from './notify';
import { cleanAlert } from './wh-alert';

// Inventory: the artifact's engine runs in the browser on the model snapshot (KV) and the team's documents (D1).
// The API stores and serves them; every change is written to the audit log.
const r = new Hono<AppEnv>();

/** The collections the engine reads and writes (artifact names). */
const COLS = new Set(['up', 'cfg', 'dec', 'camp', 'ntc', 'kpi', 'expm', 'wf', 'ovr', 'hf']);
export const DATA_KEY = 'inventory:data';
const MAX_DOC = 1_900_000; // characters; D1 holds up to 2 MB a value

// Admin, or the manager of the Inventory department. Anyone else sees nothing.
r.use('*', requireAuth, async (c: Ctx, next: Next) => {
  const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'inventory'").first<{ id: number }>();
  const u = c.get('user');
  if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
  c.set('deptId', dept.id);
  await next();
});

r.get('/data', async (c) => {
  const data = await c.env.KV.get(DATA_KEY);
  if (!data) fail(404, 'The inventory model has not been loaded yet.');
  return c.body(data!, 200, { 'content-type': 'application/json', 'cache-control': 'private, no-store' });
});

r.get('/docs', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT d.col, d.id, d.data, d.updated_at, u.name AS updated_by_name FROM inv_docs d LEFT JOIN users u ON u.id = d.updated_by',
  ).all<{ col: string; id: string; data: string; updated_at: string; updated_by_name: string | null }>();
  return c.json({ docs: results.map((d) => ({ ...d, data: JSON.parse(d.data) })) });
});

function key(c: Ctx) {
  const col = c.req.param('col') ?? '';
  const id = c.req.param('id') ?? '';
  if (!COLS.has(col)) fail(400, 'Unknown collection.');
  if (!id || id.length > 200) fail(400, 'Bad document id.');
  return { col, id };
}

r.put('/docs/:col/:id', async (c) => {
  const { col, id } = key(c);
  const text = await c.req.text();
  if (text.length > MAX_DOC) fail(400, 'The document is too large to save.');
  try {
    JSON.parse(text);
  } catch {
    fail(400, 'The document is not valid JSON.');
  }
  const user = c.get('user');
  await c.env.DB.prepare(
    `INSERT INTO inv_docs (col, id, data, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (col, id) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_at = datetime('now')`,
  )
    .bind(col, id, text, user.id)
    .run();
  // Small documents (decisions, plans, settings) are logged whole; uploads by size.
  await audit(c, 'save', `inventory_${col}`, null, c.get('deptId'), text.length <= 4000 ? { id, data: JSON.parse(text) } : { id, size: text.length });
  // A new On Hand report updates the roastery lots linked to its item codes.
  if (col === 'up' && id === 'oh') {
    const date = await syncBeanStock(c.env, user.id);
    if (date) c.executionCtx.waitUntil(checkLowStock(c.env, date, user.id).catch((e) => console.error('low stock check failed', e)));
  }
  return c.json({ ok: true });
});

// The browser's list of near-stockout and high-priority items after an On Hand upload; emailed once per report and list.
r.post('/alerts', async (c) => {
  const { date, items } = cleanAlert(await body(c));
  const sent = await warehouseAlert(c.env, c.get('deptId'), c.get('user').id, date, items);
  return c.json({ sent, items: items.length });
});

r.delete('/docs/:col/:id', async (c) => {
  const { col, id } = key(c);
  const old = await c.env.DB.prepare('SELECT data FROM inv_docs WHERE col = ? AND id = ?').bind(col, id).first<{ data: string }>();
  await c.env.DB.prepare('DELETE FROM inv_docs WHERE col = ? AND id = ?').bind(col, id).run();
  await audit(c, 'delete', `inventory_${col}`, null, c.get('deptId'), old && old.data.length <= 4000 ? { id, data: JSON.parse(old.data) } : { id });
  return c.json({ ok: true });
});

export default r;
