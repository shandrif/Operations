// Green bean samples: reading the team's sample report sheet, and matching samples so an upload is not added twice.
// Pure functions shared by the API and the screens.

export const RESULTS = ['pending', 'approved', 'not_approved'] as const;
export type SampleResult = (typeof RESULTS)[number];

export interface SampleRow {
  origin: string;
  supplier: string;
  lot: string;
  process: string;
  grade: string;
  received_date: string | null;
  bean_status: string;
  result: SampleResult;
  cupping_score: number | null;
  note: string;
}
/** A row read from a sheet, with anything that could not be read as it was. */
export interface ReadSample extends SampleRow { issues: string[] }

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const real = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // refuses 31/02 and month 13
};

/** A received date as the team types it: day first (23-08-2026, 5/9/2026) or 2026-08-23. Future dates are refused. */
export function parseDate(text: string, today: string): { date: string | null; issue?: string } {
  const t = text.trim();
  if (!t) return { date: null };
  let s: string | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) s = t;
  const m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (m) s = iso(+m[3], +m[2], +m[1]);
  if (!s || !real(s)) return { date: null, issue: `Received date "${t}" could not be read` };
  if (s > today) return { date: null, issue: `Received date "${t}" is in the future` };
  return { date: s };
}

/** The result words the team uses. Anything else is kept as a note. */
export function parseResult(text: string): { result: SampleResult; note?: string } {
  const t = text.trim();
  if (/^not\s*approved$/i.test(t)) return { result: 'not_approved' };
  if (/^approved$/i.test(t)) return { result: 'approved' };
  if (!t || /^(under\s*process|pending|in\s*process)$/i.test(t)) return { result: 'pending' };
  if (/^approved\b/i.test(t)) return { result: 'approved', note: t };
  if (/^not\s*approved\b/i.test(t)) return { result: 'not_approved', note: t };
  return { result: 'pending', note: `Result in sheet: ${t}` };
}

// Header words for each column. The first matching column wins.
const COLUMNS: [keyof SampleRow, RegExp][] = [
  ['origin', /origin|country/i],
  ['supplier', /supplier/i],
  ['lot', /\blot\b/i],
  ['process', /process/i],
  ['grade', /grade/i],
  ['received_date', /received|date/i],
  ['bean_status', /status/i],
  ['result', /result|approv/i],
  ['cupping_score', /cupping|^\s*score\s*$/i],
  ['note', /other|note|comment/i],
];
const blank = (v: string | undefined) => {
  const t = (v ?? '').trim();
  return /^[-_]+$/.test(t) ? '' : t;
};

/** Reads the sample report: finds the header row, then one sample per row that has an origin. */
export function readSheet(rows: string[][], today: string): { samples: ReadSample[]; missing: string[] } {
  const h = rows.findIndex((r) => r.some((c) => COLUMNS[0][1].test(c ?? '')));
  if (h < 0) return { samples: [], missing: ['Origin'] };
  const col = new Map<keyof SampleRow, number>();
  rows[h].forEach((c, i) => {
    const hit = COLUMNS.find(([k, re]) => !col.has(k) && re.test(c ?? ''));
    if (hit) col.set(hit[0], i);
  });
  const cell = (r: string[], k: keyof SampleRow) => (col.has(k) ? blank(r[col.get(k)!]) : '');
  const samples: ReadSample[] = [];
  for (const r of rows.slice(h + 1)) {
    const origin = cell(r, 'origin');
    if (!origin) continue;
    const issues: string[] = [];
    const notes = [cell(r, 'note')];
    const res = parseResult(cell(r, 'result'));
    if (res.note) notes.push(res.note);
    const dateText = cell(r, 'received_date');
    const d = parseDate(dateText, today);
    if (d.issue) {
      issues.push(d.issue);
      notes.push(`Received date in sheet: ${dateText}`);
    }
    let score: number | null = null;
    const scoreText = cell(r, 'cupping_score');
    if (scoreText) {
      const n = Number(scoreText);
      if (Number.isFinite(n) && n >= 0 && n <= 100) score = n;
      else {
        issues.push(`Cupping score "${scoreText}" is not a number from 0 to 100`);
        notes.push(`Cupping score in sheet: ${scoreText}`);
      }
    }
    samples.push({
      origin,
      supplier: cell(r, 'supplier'),
      lot: cell(r, 'lot'),
      process: cell(r, 'process'),
      grade: cell(r, 'grade'),
      received_date: d.date,
      bean_status: cell(r, 'bean_status'),
      result: res.result,
      cupping_score: score,
      note: notes.filter(Boolean).join('. '),
      issues,
    });
  }
  return { samples, missing: [] };
}

const norm = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Same sample: same origin, supplier, lot, process and received date, ignoring case and spacing. */
export const sampleKey = (s: Pick<SampleRow, 'origin' | 'supplier' | 'lot' | 'process' | 'received_date'>) =>
  [s.origin, s.supplier, s.lot, s.process, s.received_date].map(norm).join('|');
