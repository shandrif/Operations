import { Hono, type Next } from 'hono';
import { body, fail, requireAuth, str, type AppEnv, type Ctx } from './lib';
import { cleanMeeting } from './meetings';
import { parseReport, REPORT_NAME, type PoRow, type PrRow, type Report, type ReportKind } from './procurement-calc';
import { weekStart } from './roastery-calc';

// Procurement: the weekly Pending PRs and Pending POs exports. Each upload is kept; the latest by date is what the
// screens show. With each week's upload the team says whether they met suppliers, and what was discussed.
// Every change is written to the audit log.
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
  const [pr, po, [meetings, answers, suppliers]] = await Promise.all([
    latest<PrRow>('pr'),
    latest<PoRow>('po'),
    db.batch<any>([
      db.prepare('SELECT m.id, m.supplier, m.date, m.notes, m.notes_text, u.name AS created_by_name FROM proc_meetings m LEFT JOIN users u ON u.id = m.created_by ORDER BY m.date DESC, m.id DESC'),
      db.prepare('SELECT week_start, report_date, had_meetings FROM proc_meeting_answers ORDER BY week_start DESC'),
      db.prepare("SELECT supplier FROM proc_po_lines WHERE supplier <> '' UNION SELECT supplier FROM proc_meetings ORDER BY supplier"),
    ]),
  ]);
  return c.json({
    pr,
    po,
    uploads,
    meetings: meetings.results.map((m) => ({ ...m, notes: JSON.parse(m.notes) })),
    answers: answers.results,
    suppliers: suppliers.results.map((x) => x.supplier),
  });
});

const saudiToday = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

/** Runs a check that throws a message for the user, as a 400. */
function check<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    return fail(400, (e as Error).message);
  }
}

/** One export, as the cells of its sheet. */
function readUpload(b: Record<string, unknown>) {
  const file = str(b?.file_name, 'File name', 200);
  const date = str(b.report_date, 'Report date', 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail(400, 'Report date is not valid.');
  if (date > saudiToday()) fail(400, 'The report date is in the future.');
  if (!Array.isArray(b.cells) || !b.cells.every(Array.isArray)) fail(400, 'The file could not be read.');
  let report: Report;
  try {
    report = parseReport(b.cells as string[][]);
  } catch (e) {
    return fail(400, `${file}: ${(e as Error).message}`);
  }
  return { file, date, ...report, documents: new Set(report.rows.map((x) => (x as unknown as Record<string, string>)[DOC[report.kind]])).size };
}

/** The same kind and date uploaded again replaces the earlier upload. */
async function uploadStmts(c: Ctx, { file, date, kind, rows, documents }: NonNullable<ReturnType<typeof readUpload>>) {
  const db = c.env.DB;
  const replaced = !!(await db.prepare('SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?').bind(kind, date).first());
  const fields = FIELDS[kind];
  return [
    db.prepare(`DELETE FROM ${TABLE[kind]} WHERE upload_id IN (SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?)`).bind(kind, date),
    db.prepare('DELETE FROM proc_uploads WHERE kind = ? AND report_date = ?').bind(kind, date),
    db.prepare('INSERT INTO proc_uploads (kind, report_date, file_name, documents, lines, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)').bind(kind, date, file, documents, rows.length, c.get('user').id),
    db
      .prepare(
        `INSERT INTO ${TABLE[kind]} (upload_id, ${fields.join(', ')})
         SELECT (SELECT id FROM proc_uploads WHERE kind = ? AND report_date = ?), ${fields.map((f) => `json_extract(value, '$.${f}')`).join(', ')} FROM json_each(?)`,
      )
      .bind(kind, date, JSON.stringify(rows)),
    logStmt(c, 'upload', `${REPORT_NAME[kind]} report`, { name: file, kind, report_date: date, documents, lines: rows.length, replaced }),
  ];
}

type Meeting = ReturnType<typeof cleanMeeting>;
const newMeeting = (c: Ctx, m: Meeting) => [
  c.env.DB.prepare('INSERT INTO proc_meetings (supplier, date, notes, notes_text, created_by) VALUES (?, ?, ?, ?, ?)').bind(m.supplier, m.date, JSON.stringify(m.notes), m.text, c.get('user').id),
  logStmt(c, 'create', 'supplier meeting', { name: m.supplier, date: m.date, notes: m.text }),
];

/**
 * The weekly upload: one or both reports, whether they met suppliers, and the meetings. All of it is saved or none.
 * The question is asked once per HM week, by the newest report date in the upload.
 */
r.post('/uploads', async (c) => {
  const b = await body(c);
  if (!Array.isArray(b.reports) || !b.reports.length) fail(400, 'Refresh the page, then choose the files again.');
  const uploads = (b.reports as Record<string, unknown>[]).map((x) => readUpload(x)!);
  if (new Set(uploads.map((u) => u.kind)).size !== uploads.length) fail(400, 'Upload one Pending PRs and one Pending POs file at a time.');
  const date = uploads.map((u) => u.date).sort().at(-1)!;
  const week = weekStart(date);
  const db = c.env.DB;

  const answered = await db.prepare('SELECT 1 FROM proc_meeting_answers WHERE week_start = ?').bind(week).first();
  if (!answered && typeof b.had_meetings !== 'boolean') fail(400, 'Say whether you met any suppliers this week.');
  const list = b.had_meetings === true ? b.meetings : [];
  if (!Array.isArray(list) || list.length > 20 || (b.had_meetings === true && !list.length)) fail(400, 'Add the suppliers you met.');
  const meetings = check(() => (list as unknown[]).map((m) => cleanMeeting(m, saudiToday())));

  const stmts = (await Promise.all(uploads.map((u) => uploadStmts(c, u)))).flat();
  if (typeof b.had_meetings === 'boolean' && (!answered || b.had_meetings))
    stmts.push(
      db
        .prepare(
          `INSERT INTO proc_meeting_answers (week_start, report_date, had_meetings, answered_by) VALUES (?, ?, ?, ?)
           ON CONFLICT (week_start) DO UPDATE SET had_meetings = excluded.had_meetings, answered_by = excluded.answered_by, answered_at = datetime('now')`,
        )
        .bind(week, date, b.had_meetings ? 1 : 0, c.get('user').id),
      logStmt(c, 'answer', 'supplier meetings question', { report_date: date, had_meetings: b.had_meetings }),
    );
  await db.batch([...stmts, ...meetings.flatMap((m) => newMeeting(c, m))]);
  return c.json({ ok: true }, 201);
});

// ---------- supplier meetings, outside the weekly upload ----------

r.post('/meetings', async (c) => {
  const b = await body(c);
  await c.env.DB.batch(newMeeting(c, check(() => cleanMeeting(b, saudiToday()))));
  return c.json({ ok: true }, 201);
});

const meetingOf = async (c: Ctx) =>
  (await c.env.DB.prepare('SELECT id, supplier, date, notes_text FROM proc_meetings WHERE id = ?').bind(Number(c.req.param('id'))).first<{ id: number; supplier: string; date: string; notes_text: string }>()) ??
  fail(404, 'Meeting not found.');

r.put('/meetings/:id', async (c) => {
  const old = (await meetingOf(c))!;
  const b = await body(c);
  const m = check(() => cleanMeeting(b, saudiToday()));
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE proc_meetings SET supplier = ?, date = ?, notes = ?, notes_text = ?, updated_at = datetime('now') WHERE id = ?").bind(m.supplier, m.date, JSON.stringify(m.notes), m.text, old.id),
    logStmt(c, 'update', 'supplier meeting', { name: m.supplier, date: m.date, notes: m.text, before: { supplier: old.supplier, date: old.date, notes: old.notes_text } }),
  ]);
  return c.json({ ok: true });
});

r.delete('/meetings/:id', async (c) => {
  const old = (await meetingOf(c))!;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM proc_meetings WHERE id = ?').bind(old.id),
    logStmt(c, 'delete', 'supplier meeting', { name: old.supplier, date: old.date, notes: old.notes_text }),
  ]);
  return c.json({ ok: true });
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
    logStmt(c, 'delete', `${REPORT_NAME[up.kind]} report`, { name: up.file_name, kind: up.kind, report_date: up.report_date, documents: up.documents, lines: up.lines }),
  ]);
  return c.json({ ok: true });
});

/** The audit entry, written in the same batch as the change itself. */
const logStmt = (c: Ctx, action: string, entity: string, details: Record<string, unknown>) =>
  c.env.DB
    .prepare('INSERT INTO audit_log (user_id, department_id, action, entity, details) VALUES (?, ?, ?, ?, ?)')
    .bind(c.get('user').id, c.get('deptId'), action, entity, JSON.stringify(details));

export default r;
