// Warehouse dead stock: the month's headline figures, value at risk by expiry bucket, and the recoverable stock
// list with its status. Mounted at /api/warehouse/deadstock.
import { Hono } from 'hono';
import { body, fail, str, type AppEnv } from '../lib';
import { BASES, FIELD_LABELS, GROUPS, INTEGER_FIELDS, MONTH_FIELDS, STATUSES, type MonthField } from './deadstock-calc';
import { isMonth, log, month, num, text, warehouseOnly } from './common';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

type Row = Record<string, unknown>;
type C = { env: AppEnv['Bindings'] };

function fieldValue(f: MonthField, v: unknown) {
  const n = num(v, FIELD_LABELS[f], { min: 0 });
  if (n != null && INTEGER_FIELDS.includes(f) && !Number.isInteger(n)) fail(400, `${FIELD_LABELS[f]} must be a whole number.`);
  return n;
}

const oneOf = <T extends string>(v: unknown, list: readonly { key: T }[], field: string): T =>
  list.some((x) => x.key === v) ? (v as T) : fail(400, `${field} is not valid.`);

const id = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(404, 'Not found.');
};

/** What changed between the stored row and the new values, as { field: { old, new } }. */
const diff = (cur: Row, next: Row) =>
  Object.fromEntries(Object.keys(next).filter((k) => cur[k] !== next[k]).map((k) => [k, { old: cur[k] ?? null, new: next[k] }]));

const MONTHS_SQL = `SELECT month FROM wh_deadstock_months UNION SELECT month FROM wh_deadstock_buckets
  UNION SELECT month FROM wh_deadstock_actions ORDER BY month`;

// ---------- reading ----------

/** One month: headline figures, buckets and recovery lines. Without ?month, the latest month that has data. */
r.get('/', async (c) => {
  const { results: months } = await c.env.DB.prepare(MONTHS_SQL).all<{ month: string }>();
  const q = c.req.query('month');
  const m = q ? month(q) : (months.at(-1)?.month ?? null);
  if (!m) return c.json({ month: null, months: [], summary: null, buckets: [], actions: [] });
  const [summary, buckets, actions] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT * FROM wh_deadstock_months WHERE month = ?').bind(m),
    c.env.DB.prepare('SELECT * FROM wh_deadstock_buckets WHERE month = ? ORDER BY sort_order, from_days, id').bind(m),
    c.env.DB.prepare('SELECT * FROM wh_deadstock_actions WHERE month = ? ORDER BY sort_order, id').bind(m),
  ]);
  return c.json({
    month: m,
    months: months.map((x) => x.month),
    summary: summary.results[0] ?? null,
    buckets: buckets.results,
    actions: actions.results,
  });
});

// ---------- headline figures ----------

/** Save one or more headline figures of a month. */
r.put('/months/:month', async (c) => {
  const m = month(c.req.param('month'));
  const b = await body(c);
  const set: Row = {};
  for (const f of MONTH_FIELDS) if (f in b) set[f] = fieldValue(f, b[f]);
  if ('note' in b) set.note = text(b.note);
  const cols = Object.keys(set);
  if (!cols.length) return fail(400, 'Nothing to save.');
  const old = await c.env.DB.prepare('SELECT * FROM wh_deadstock_months WHERE month = ?').bind(m).first<Row>();
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_deadstock_months (month, ${cols.join(', ')}, updated_by) VALUES (?, ${cols.map(() => '?').join(', ')}, ?)
     ON CONFLICT(month) DO UPDATE SET ${cols.map((k) => `${k} = excluded.${k}`).join(', ')},
       updated_by = excluded.updated_by, updated_at = datetime('now') RETURNING *`,
  )
    .bind(m, ...cols.map((k) => set[k]), c.get('user').id)
    .first();
  await log(c, old ? 'update' : 'create', 'dead stock month', null, { month: m, changes: diff(old ?? {}, set) });
  return c.json({ summary: row });
});

/** Start an empty month from the latest earlier month: its buckets and recovery lines, to be updated. */
r.post('/copy', async (c) => {
  const b = await body(c);
  const m = month(b.month);
  const has = await c.env.DB.prepare(
    'SELECT (SELECT COUNT(*) FROM wh_deadstock_buckets WHERE month = ?1) + (SELECT COUNT(*) FROM wh_deadstock_actions WHERE month = ?1) AS n',
  )
    .bind(m)
    .first<{ n: number }>();
  if (has!.n) return fail(409, 'This month already has buckets or recovery lines.');
  const src = await c.env.DB.prepare(
    `SELECT MAX(month) AS month FROM (SELECT month FROM wh_deadstock_buckets UNION SELECT month FROM wh_deadstock_actions) WHERE month < ?`,
  )
    .bind(m)
    .first<{ month: string | null }>();
  const from = src?.month;
  if (!from || !isMonth(from)) return fail(400, 'There is no earlier month to copy from.');
  const uid = c.get('user').id;
  const [bk, ac] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO wh_deadstock_buckets (month, label, from_days, to_days, value, sort_order, updated_by)
       SELECT ?, label, from_days, to_days, value, sort_order, ? FROM wh_deadstock_buckets WHERE month = ?`,
    ).bind(m, uid, from),
    c.env.DB.prepare(
      `INSERT INTO wh_deadstock_actions (month, grp, item, action, qty, unit_price, basis, status, note, sort_order, updated_by)
       SELECT ?, grp, item, action, qty, unit_price, basis, status, note, sort_order, ? FROM wh_deadstock_actions WHERE month = ? ORDER BY sort_order, id`,
    ).bind(m, uid, from),
  ]);
  const copied = { buckets: bk.meta.changes ?? 0, actions: ac.meta.changes ?? 0 };
  await log(c, 'create', 'dead stock month', null, { month: m, copied_from: from, ...copied });
  return c.json({ copied_from: from, ...copied }, 201);
});

// ---------- expiry buckets ----------

function bucketFields(b: Row) {
  const label = str(b.label, 'Bucket', 60).replace(/\s+/g, ' ');
  const days = (v: unknown, f: string) => {
    const n = num(v, f, { min: -99999, max: 99999 });
    if (n != null && !Number.isInteger(n)) fail(400, `${f} must be a whole number of days.`);
    return n;
  };
  const from_days = days(b.from_days, 'From (days)');
  const to_days = days(b.to_days, 'To (days)');
  if (from_days != null && to_days != null && from_days > to_days) fail(400, 'From (days) must not be after To (days).');
  return { label, from_days, to_days, value: num(b.value, 'Value at risk', { min: 0 }) };
}

const bucketClash = async (c: C, m: string, label: string, except = 0) =>
  !!(await c.env.DB.prepare('SELECT 1 FROM wh_deadstock_buckets WHERE month = ? AND label = ? AND id <> ?').bind(m, label, except).first());

r.post('/buckets', async (c) => {
  const b = await body(c);
  const m = month(b.month);
  const f = bucketFields(b);
  if (await bucketClash(c, m, f.label)) return fail(409, 'This month already has a bucket with that name.');
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_deadstock_buckets (month, label, from_days, to_days, value, sort_order, updated_by)
     VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wh_deadstock_buckets WHERE month = ?), ?) RETURNING *`,
  )
    .bind(m, f.label, f.from_days, f.to_days, f.value, m, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'dead stock bucket', row!.id, { month: m, ...f });
  return c.json({ bucket: row }, 201);
});

r.patch('/buckets/:id', async (c) => {
  const bid = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_deadstock_buckets WHERE id = ?').bind(bid).first<Row>();
  if (!cur) return fail(404, 'Bucket not found.');
  const b = await body(c);
  const f = bucketFields({ label: cur.label, from_days: cur.from_days, to_days: cur.to_days, value: cur.value, ...b });
  if (await bucketClash(c, cur.month as string, f.label, bid)) return fail(409, 'This month already has a bucket with that name.');
  const row = await c.env.DB.prepare(
    `UPDATE wh_deadstock_buckets SET label = ?, from_days = ?, to_days = ?, value = ?, updated_by = ?, updated_at = datetime('now')
     WHERE id = ? RETURNING *`,
  )
    .bind(f.label, f.from_days, f.to_days, f.value, c.get('user').id, bid)
    .first();
  await log(c, 'update', 'dead stock bucket', bid, { month: cur.month, label: cur.label, changes: diff(cur, f) });
  return c.json({ bucket: row });
});

r.delete('/buckets/:id', async (c) => {
  const bid = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_deadstock_buckets WHERE id = ?').bind(bid).first<Row>();
  if (!cur) return fail(404, 'Bucket not found.');
  await c.env.DB.prepare('DELETE FROM wh_deadstock_buckets WHERE id = ?').bind(bid).run();
  const { month: m, label, from_days, to_days, value } = cur;
  await log(c, 'delete', 'dead stock bucket', bid, { month: m, label, from_days, to_days, value });
  return c.json({ ok: true });
});

// ---------- recovery lines ----------

function actionFields(b: Row) {
  const qty = num(b.qty, 'Qty', { min: 0 });
  if (qty == null) fail(400, 'Qty is required.');
  const unit_price = num(b.unit_price, 'Unit price', { min: 0 });
  if (unit_price == null) fail(400, 'Unit price is required.');
  return {
    grp: oneOf(b.grp, GROUPS, 'Group'),
    item: str(b.item, 'Item name', 300).replace(/\s+/g, ' '),
    action: text(b.action, 300),
    qty: qty as number,
    unit_price: unit_price as number,
    basis: oneOf(b.basis, BASES, 'Basis'),
    status: oneOf(b.status, STATUSES, 'Status'),
    note: text(b.note),
  };
}

r.post('/actions', async (c) => {
  const b = await body(c);
  const m = month(b.month);
  const f = actionFields({ basis: 'full', status: 'pending', ...b });
  const row = await c.env.DB.prepare(
    `INSERT INTO wh_deadstock_actions (month, grp, item, action, qty, unit_price, basis, status, note, sort_order, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wh_deadstock_actions WHERE month = ?), ?) RETURNING *`,
  )
    .bind(m, f.grp, f.item, f.action, f.qty, f.unit_price, f.basis, f.status, f.note, m, c.get('user').id)
    .first<{ id: number }>();
  await log(c, 'create', 'dead stock recovery line', row!.id, { month: m, ...f });
  return c.json({ action: row }, 201);
});

/** Edit a line; the screen also uses this for a status change alone. */
r.patch('/actions/:id', async (c) => {
  const aid = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_deadstock_actions WHERE id = ?').bind(aid).first<Row>();
  if (!cur) return fail(404, 'Recovery line not found.');
  const b = await body(c);
  const { grp, item, action, qty, unit_price, basis, status, note } = cur;
  const f = actionFields({ grp, item, action, qty, unit_price, basis, status, note, ...b });
  const row = await c.env.DB.prepare(
    `UPDATE wh_deadstock_actions SET grp = ?, item = ?, action = ?, qty = ?, unit_price = ?, basis = ?, status = ?, note = ?,
       updated_by = ?, updated_at = datetime('now') WHERE id = ? RETURNING *`,
  )
    .bind(f.grp, f.item, f.action, f.qty, f.unit_price, f.basis, f.status, f.note, c.get('user').id, aid)
    .first();
  await log(c, 'update', 'dead stock recovery line', aid, { month: cur.month, item: cur.item, changes: diff(cur, f) });
  return c.json({ action: row });
});

r.delete('/actions/:id', async (c) => {
  const aid = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_deadstock_actions WHERE id = ?').bind(aid).first<Row>();
  if (!cur) return fail(404, 'Recovery line not found.');
  await c.env.DB.prepare('DELETE FROM wh_deadstock_actions WHERE id = ?').bind(aid).run();
  const { month: m, grp, item, action, qty, unit_price, basis, status, note } = cur;
  await log(c, 'delete', 'dead stock recovery line', aid, { month: m, grp, item, action, qty, unit_price, basis, status, note });
  return c.json({ ok: true });
});

export default r;
