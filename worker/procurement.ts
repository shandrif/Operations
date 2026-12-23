import { Hono, type Next } from 'hono';
import { body, fail, requireAuth, str, type AppEnv, type Ctx } from './lib';
import { parseReport, REPORT_NAME, type PoRow, type PrRow, type Report, type ReportKind } from './procurement-calc';

// Procurement: the weekly Pending PRs and Pending POs exports. Each upload is kept; the latest by date is what the
// screens show. Every change is written to the audit log.
const r = new Hono<AppEnv>();

const TABLE = { pr: 'proc_pr_lines', po: 'proc_po_lines' } as const;
const DOC = { pr: 'requisition', po: 'order_no' } as const;
const FIELDS = {
  pr: ['requisition', 'line', 'item', 'description', 'requester', 'quantity', 'uom', 'currency', 'location', 'buyer', 'category', 'created'],
  po: ['order_no', 'description', 'supplier', 'amount', 'currency', 'status', 'created', 'buyer', 'requisition'],
} as const;

interface Upload { id: number; kind: ReportKind; report_date: string; file_name: string; documents: number; lines: number; uploaded_at: string; uploaded_by_name: string | null }

// Admin, or the manager of the Procurement department. Anyone else sees nothing.
r.use('*', requireAuth, async (c: Ctx, next: Next) => {
  const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'procurement'").first<{ id: number }>();
  const u = c.get('user');
  if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
  c.set('deptId', dept.id);
  await next();
});

/** The latest report of each kind, the documents in the one before it, and every upload. */
r.get('/', async (c) => {
  const db = c.env.DB;
  const { results: uploads } = await db
    .prepare('SELECT p.id, p.kind, p.report_date, p.file_name, p.documents, p.lines, p.uploaded_at, u.name AS uploaded_by_name FROM proc_uploads p LEFT JOIN users u ON u.id = p.uploaded_by ORDER BY p.report_date DESC, p.kind')
    .all<Upload>();
  const latest = async <T>(kind: ReportKind) => {
    const [now, before] = uploads.filter((u) => u.kind === kind);
    if (!now) return null;
    const [rows, prev] = await db.batch<any>([
      db.prepare(`SELECT ${FIELDS[kind].join(', ')} FROM ${TABLE[kind]} WHERE upload_id = ? ORDER BY id`).bind(now.id),
      db.prepare(`SELECT DISTINCT ${DOC[kind]} AS doc FROM ${TABLE[kind]} WHERE upload_id = ?`).bind(before?.id ?? 0),
    ]);
    return { date: now.report_date, rows: rows.results as T[], previous: before ? { date: before.report_date, documents: prev.results.map((x: { doc: string }) => x.doc) } : null };
  };
  const [pr, po] = await Promise.all([latest<PrRow>('pr'), latest<PoRow>('po')]);
  return c.json({ pr, po, uploads });
});

/** One export, as the cells of its sheet. The same kind and date uploaded again replaces the earlier upload. */
r.post('/uploads', async (c) => {
  const b = await body(c);
  const file = str(b.file_name, 'File name', 200);
  const date = str(b.report_date, 'Report date', 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail(400, 'Report date is not valid.');
  if (date > new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10)) fail(400, 'The report date is in the future.');
  if (!Array.isArray(b.cells) || !b.cells.every(Array.isArray)) fail(400, 'The file could not be read.');
  let report: Report;
  try {
    report = parseReport(b.cells as string[][]);
  } catch (e) {
    return fail(400, (e as Error).message);
  }

  const { kind, rows } = report;
  const db = c.env.DB;
  const user = c.get('user');
  const documents = new Set(rows.map((x) => (x as unknown as Record<string, string>)[DOC[kind]])).size;
  const replaced = await db.prepare('SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?').bind(kind, date).first();
  const fields = FIELDS[kind];
  await db.batch([
    db.prepare(`DELETE FROM ${TABLE[kind]} WHERE upload_id IN (SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?)`).bind(kind, date),
    db.prepare('DELETE FROM proc_uploads WHERE kind = ? AND report_date = ?').bind(kind, date),
    db.prepare('INSERT INTO proc_uploads (kind, report_date, file_name, documents, lines, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)').bind(kind, date, file, documents, rows.length, user.id),
    db
      .prepare(
        `INSERT INTO ${TABLE[kind]} (upload_id, ${fields.join(', ')})
         SELECT (SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?), ${fields.map((f) => `json_extract(value, '$.${f}')`).join(', ')} FROM json_each(?)`,
      )
      .bind(kind, date, JSON.stringify(rows)),
    logStmt(c, 'upload', { name: file, kind, report_date: date, documents, lines: rows.length, replaced: !!replaced }),
  ]);
  return c.json({ kind, report_date: date, documents, lines: rows.length, replaced: !!replaced }, 201);
});

/** Removes a report uploaded by mistake, for example with the wrong date. */
r.delete('/uploads/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const up = await db.prepare('SELECT * FROM proc_uploads WHERE id = ?').bind(id).first<Upload>();
  if (!up) return fail(404, 'Report not found.');
  await db.batch([
    db.prepare(`DELETE FROM ${TABLE[up.kind]} WHERE upload_id = ?`).bind(id),
    db.prepare('DELETE FROM proc_uploads WHERE id = ?').bind(id),
    logStmt(c, 'delete', { name: up.file_name, kind: up.kind, report_date: up.report_date, documents: up.documents, lines: up.lines }),
  ]);
  return c.json({ ok: true });
});

/** The audit entry, written in the same batch as the change itself. */
const logStmt = (c: Ctx, action: string, details: { kind: ReportKind } & Record<string, unknown>) =>
  c.env.DB
    .prepare('INSERT INTO audit_log (user_id, department_id, action, entity, details) VALUES (?, ?, ?, ?, ?)')
    .bind(c.get('user').id, c.get('deptId'), action, `${REPORT_NAME[details.kind]} report`, JSON.stringify(details));

export default r;
