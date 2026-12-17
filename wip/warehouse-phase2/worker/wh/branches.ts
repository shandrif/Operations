// Warehouse branch master: every branch with its region, city, area manager and ROM contact, open or closed.
// Mounted at /api/warehouse/branches. Counts per region are worked out in branches-calc.ts.
import { Hono } from 'hono';
import { body, fail, isUniqueError, str, type AppEnv } from '../lib';
import { REGIONS, STATUSES, aliasList, cleanPhone, findClash, type Region, type Status } from './branches-calc';
import { date, log, text, warehouseOnly } from './common';

const r = new Hono<AppEnv>();
r.use('*', ...warehouseOnly);

type Row = Record<string, unknown>;
interface Stored extends Row {
  id: number;
  name: string;
  region: Region;
  aliases: string;
  status: Status;
}

const id = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fail(404, 'Not found.');
};

/** What changed between the stored row and the new values, as { field: { old, new } }. */
const diff = (cur: Row, next: Row) =>
  Object.fromEntries(Object.keys(next).filter((k) => cur[k] !== next[k]).map((k) => [k, { old: cur[k] ?? null, new: next[k] }]));

const parse = (b: Stored) => ({ ...b, aliases: JSON.parse(b.aliases || '[]') as string[] });

function fields(b: Row) {
  const name = str(b.name, 'Branch name', 120).replace(/\s+/g, ' ');
  if (!REGIONS.includes(b.region as Region)) fail(400, `Region must be one of ${REGIONS.join(', ')}.`);
  if (!STATUSES.some((s) => s.key === b.status)) fail(400, 'Status must be open or closed.');
  const status = b.status as Status;
  const rom_phone = cleanPhone(text(b.rom_phone, 40));
  if (rom_phone == null) fail(400, 'ROM phone is not a phone number.');
  const rom_email = text(b.rom_email, 254).toLowerCase();
  if (rom_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rom_email)) fail(400, 'ROM email is not valid.');
  const closed_on = status === 'closed' && b.closed_on != null && b.closed_on !== '' ? date(b.closed_on, 'Closed on') : null;
  const raw = b.aliases;
  if (!Array.isArray(raw) && typeof raw !== 'string') fail(400, 'Other spellings must be a list.');
  const aliases = aliasList(Array.isArray(raw) ? raw.map((a) => text(a, 120)) : text(raw, 2000), name);
  if (aliases.length > 30) fail(400, 'A branch can have at most 30 other spellings.');
  return {
    name,
    region: b.region as Region,
    city: text(b.city, 80),
    area_manager: text(b.area_manager, 120).replace(/\s+/g, ' '),
    rom_name: text(b.rom_name, 120).replace(/\s+/g, ' '),
    rom_phone: rom_phone as string,
    rom_email,
    status,
    closed_on,
    aliases: JSON.stringify(aliases),
    note: text(b.note),
  };
}

type Fields = ReturnType<typeof fields>;

async function clash(c: { env: AppEnv['Bindings'] }, f: Fields, except: number) {
  const { results } = await c.env.DB.prepare('SELECT id, name, aliases FROM wh_branches').all<Stored>();
  const other = findClash(results.map(parse), f.name, JSON.parse(f.aliases), except);
  if (other) fail(409, `${other} already uses that name or spelling.`);
}

// ---------- reading ----------

/** Every branch, open and closed, in region order and the sheet's order within a region. */
r.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM wh_branches ORDER BY CASE region ${REGIONS.map((x, i) => `WHEN '${x}' THEN ${i}`).join(' ')} END, sort_order, name`,
  ).all<Stored>();
  return c.json({ branches: results.map(parse) });
});

// ---------- writing ----------

r.post('/', async (c) => {
  const f = fields({ status: 'open', aliases: [], ...(await body(c)) });
  await clash(c, f, 0);
  const cols = Object.keys(f) as (keyof Fields)[];
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO wh_branches (${cols.join(', ')}, sort_order, updated_by)
       VALUES (${cols.map(() => '?').join(', ')}, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wh_branches), ?) RETURNING *`,
    )
      .bind(...cols.map((k) => f[k]), c.get('user').id)
      .first<Stored>();
    await log(c, 'create', 'branch', row!.id, f);
    return c.json({ branch: parse(row!) }, 201);
  } catch (e) {
    if (isUniqueError(e)) return fail(409, 'A branch with that name already exists.');
    throw e;
  }
});

/** Edit a branch. Closing and reopening are edits of status (and the closing date). */
r.patch('/:id', async (c) => {
  const bid = id(c.req.param('id'));
  const cur = await c.env.DB.prepare('SELECT * FROM wh_branches WHERE id = ?').bind(bid).first<Stored>();
  if (!cur) return fail(404, 'Branch not found.');
  const b = await body(c);
  const f = fields({ ...parse(cur), ...b });
  await clash(c, f, bid);
  const changes = diff(cur, f);
  if (!Object.keys(changes).length) return c.json({ branch: parse(cur) });
  const cols = Object.keys(f) as (keyof Fields)[];
  try {
    const row = await c.env.DB.prepare(
      `UPDATE wh_branches SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = datetime('now') WHERE id = ? RETURNING *`,
    )
      .bind(...cols.map((k) => f[k]), c.get('user').id, bid)
      .first<Stored>();
    const action = cur.status !== f.status ? (f.status === 'closed' ? 'close' : 'reopen') : 'update';
    await log(c, action, 'branch', bid, { name: cur.name, changes });
    return c.json({ branch: parse(row!) });
  } catch (e) {
    if (isUniqueError(e)) return fail(409, 'A branch with that name already exists.');
    throw e;
  }
});

export default r;
