// Reads a month's PRODUCTION UPDATES sheet into what the screens show: the columns (blends, REJECTION, IN KG
// ROASTED, GREEN, NOTE), the day rows, the totals table (TOTAL BATCHES, TOTAL ROASTED, TOTAL GREEN, %) and the
// totals below it (espresso, drip, ALL ROASTED ...). Every figure comes from the sheet's own cells and formulas.
import { addr, cellInput, dayRows, evaluate, parseAddr, type Cell, type SheetData, type Val } from './sheet';

export type ColKind = 'blend' | 'rejection' | 'roasted' | 'green' | 'note';
export interface SheetCol { col: number; letter: string; label: string; kind: ColKind }
export interface SheetDay { row: number; date: string }
export interface TableRow { row: number; label: string }
export interface Figure { cell: string; label: string; percent: boolean }
export interface Line { row: number; figures: Figure[] }
export interface Layout {
  dateCol: number;
  cols: SheetCol[];
  days: SheetDay[];
  table: TableRow[]; // rows under the days that total each column
  lines: Line[]; // the totals further down
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const kindOf = (label: string): ColKind =>
  /^REJECTION$/i.test(label) ? 'rejection' : /^IN KG ROASTED$/i.test(label) ? 'roasted' : /^GREEN$/i.test(label) ? 'green' : /^NOTES?$/i.test(label) ? 'note' : 'blend';

export function readLayout(data: SheetData): Layout | null {
  const dr = dayRows(data);
  if (!dr) return null;
  const { dateCol, first, last } = dr;
  const text = (r: number, c: number) => {
    const v = data.cells[addr(c, r)]?.v;
    return typeof v === 'string' && v.trim() ? clean(v) : null;
  };
  const cols: SheetCol[] = [];
  for (let c = dateCol + 1; c <= data.maxCol; c++) {
    const label = text(first - 1, c);
    if (label) cols.push({ col: c, letter: addr(c, 1).replace(/\d+$/, ''), label, kind: kindOf(label) });
  }
  const days: SheetDay[] = [];
  for (let r = first; r <= last; r++) {
    const d = data.cells[addr(dateCol, r)]?.d;
    if (d) days.push({ row: r, date: d });
  }
  // The totals table: the rows right under the days with a label in the date column.
  const table: TableRow[] = [];
  let r = last + 1;
  for (; r <= data.maxRow && text(r, dateCol); r++) table.push({ row: r, label: text(r, dateCol)! });

  // Merged blocks: only the top left cell holds anything.
  const hidden = new Set<string>();
  for (const m of data.merges) {
    const [a, b] = m.split(':').map((x) => parseAddr(x)!);
    for (let y = a.row; y <= b.row; y++) for (let x = a.col; x <= b.col; x++) if (y !== a.row || x !== a.col) hidden.add(addr(x, y));
  }
  const isFigure = (c: Cell | undefined) => !!c && (c.f != null || typeof c.v === 'number');
  // Further down, each row's figures are labelled by the text just before them on the row.
  const lines: Line[] = [];
  const labelOf = new Map<string, string>();
  for (; r <= data.maxRow; r++) {
    const figures: Figure[] = [];
    let pending: string | null = null;
    for (let c = 1; c <= data.maxCol; c++) {
      const a = addr(c, r);
      if (hidden.has(a)) continue;
      const cell = data.cells[a];
      const t = text(r, c);
      if (t) pending = t;
      else if (isFigure(cell)) {
        figures.push({ cell: a, label: pending ?? '', percent: false });
        if (pending) labelOf.set(a, pending);
        pending = null;
      }
    }
    if (figures.length) lines.push({ row: r, figures });
  }
  // A figure with no label of its own, like =U45/U50*100, is named after what it divides.
  const tableLabel = (a: string) => {
    const p = parseAddr(a)!;
    const row = table.find((t) => t.row === p.row);
    const col = cols.find((x) => x.col === p.col);
    return row && col ? `${row.label} ${col.label}` : null;
  };
  const name = (a: string) => labelOf.get(a) ?? tableLabel(a) ?? a;
  for (const line of lines)
    for (const f of line.figures) {
      const formula = data.cells[f.cell]?.f;
      const pct = formula ? /^\$?([A-Z]{1,3}\$?\d+)\/\$?([A-Z]{1,3}\$?\d+)\*100$/i.exec(formula.replace(/\s|\$/g, '')) : null;
      if (pct) f.percent = true;
      if (!f.label) f.label = pct ? `${name(pct[1].toUpperCase())} as % of ${name(pct[2].toUpperCase())}` : formula ? `=${formula}` : f.cell;
    }
  return { dateCol, cols, days, table, lines };
}

// A value as the app shows it: thousands separators, up to 2 decimals; errors and empty cells as a dash.
export function showNum(v: Val | undefined): string {
  if (v == null || v === '') return '';
  if (typeof v === 'object') return '—';
  if (typeof v === 'string') return v;
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
// The value of a cell: a formula's result, a typed number or text, or nothing.
export function valueOf(data: SheetData, values: Map<string, Val>, a: string): Val {
  const c = data.cells[a];
  if (!c) return null;
  if (c.f != null) return values.get(a) ?? null;
  return c.v ?? null;
}

// ---------- day figures ----------
export interface DayFigures { date: string; green: number; roasted: number; rejected: number; batches: Record<string, number> }

/** Each day's green, roasted and rejected kg and its batches per blend, from the sheet's own cells and formulas. */
export function sheetDayFigures(data: SheetData): DayFigures[] {
  const L = readLayout(data);
  if (!L) return [];
  const values = evaluate(data.cells);
  const n = (a: string) => {
    const v = valueOf(data, values, a);
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const first = (k: ColKind, row: number) => {
    const c = L.cols.find((x) => x.kind === k);
    return c ? n(c.letter + row) : 0;
  };
  return L.days.map((d) => {
    const batches: Record<string, number> = {};
    for (const c of L.cols) if (c.kind === 'blend' && n(c.letter + d.row)) batches[c.label] = n(c.letter + d.row);
    return { date: d.date, green: first('green', d.row), roasted: first('roasted', d.row), rejected: first('rejection', d.row), batches };
  });
}

// ---------- batch sizes ----------
// The sheet turns batches into kg by multiplying each blend by a fixed kg per batch (green going in, roasted coming
// out), typed into its formulas. These read those numbers and write one size per blend back into every formula.
export interface BatchSize { letter: string; label: string; green: number | null; roasted: number | null }

const tableRow = (L: Layout, re: RegExp) => L.table.find((t) => re.test(t.label))?.row;
function factor(f: string | undefined, cell: string): number | null {
  const m = f ? new RegExp(`(?:^|[^A-Z$])\\$?${cell.replace(/\d+$/, '')}\\$?${cell.replace(/^[A-Z]+/, '')}\\*([\\d.]+)(?![\\d.])`, 'i').exec(f.replace(/\s/g, '')) : null;
  return m ? Number(m[1]) : null;
}
// The size most day rows use, else the one in the totals row.
function sizeOf(data: SheetData, L: Layout, letter: string, kind: 'green' | 'roasted'): number | null {
  const col = L.cols.find((c) => c.kind === kind);
  const counts = new Map<number, number>();
  if (col)
    for (const d of L.days) {
      const n = factor(data.cells[`${col.letter}${d.row}`]?.f, `${letter}${d.row}`);
      if (n != null) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  const total = tableRow(L, kind === 'green' ? /GREEN/i : /ROASTED/i);
  const batches = tableRow(L, /BATCH/i);
  return total && batches ? factor(data.cells[`${letter}${total}`]?.f, `${letter}${batches}`) : null;
}
export function batchSizes(data: SheetData, L: Layout): BatchSize[] {
  return L.cols
    .filter((c) => c.kind === 'blend')
    .map((c) => ({ letter: c.letter, label: c.label, green: sizeOf(data, L, c.letter, 'green'), roasted: sizeOf(data, L, c.letter, 'roasted') }));
}
// The cell changes that make every day row and the TOTAL ROASTED / TOTAL GREEN rows use these sizes.
export function batchSizeChanges(data: SheetData, L: Layout, sizes: { letter: string; green: number; roasted: number }[]) {
  const changes: { cell: string; from: string; to: string }[] = [];
  const set = (cell: string, f: string) => {
    const from = cellInput(data.cells[cell]);
    if (from.replace(/\s/g, '') !== `=${f}`) changes.push({ cell, from, to: `=${f}` });
  };
  const roastedCol = L.cols.find((c) => c.kind === 'roasted');
  const greenCol = L.cols.find((c) => c.kind === 'green');
  const rejection = L.cols.find((c) => c.kind === 'rejection');
  for (const d of L.days) {
    if (roastedCol) set(`${roastedCol.letter}${d.row}`, sizes.map((x) => `${x.letter}${d.row}*${x.roasted}`).join('+'));
    if (greenCol)
      set(`${greenCol.letter}${d.row}`, [...sizes.map((x) => `${x.letter}${d.row}*${x.green}`), ...(rejection ? [`${rejection.letter}${d.row}`] : [])].join('+'));
  }
  const batches = tableRow(L, /BATCH/i);
  const totalRoasted = tableRow(L, /ROASTED/i);
  const totalGreen = tableRow(L, /GREEN/i);
  if (batches)
    for (const x of sizes) {
      if (totalRoasted) set(`${x.letter}${totalRoasted}`, `${x.letter}${batches}*${x.roasted}`);
      if (totalGreen) set(`${x.letter}${totalGreen}`, `${x.letter}${batches}*${x.green}`);
    }
  return changes;
}

// The cell changes that count a blend in the sheet's drip totals (TOTAL ROASTED DRIP and TOTAL BRAZIL CONSUMPTION).
export function dripChanges(data: SheetData, L: Layout, letter: string) {
  const changes: { cell: string; from: string; to: string }[] = [];
  for (const [label, row] of [[/^TOTAL ROASTED DRIP$/i, tableRow(L, /ROASTED/i)], [/^TOTAL BRAZIL CONSUMPTION$/i, tableRow(L, /GREEN/i)]] as const) {
    const cell = L.lines.flatMap((l) => l.figures).find((f) => label.test(f.label))?.cell;
    const from = cell ? cellInput(data.cells[cell]) : '';
    if (cell && row && from.startsWith('=') && !from.slice(1).split('+').includes(`${letter}${row}`)) changes.push({ cell, from, to: `${from}+${letter}${row}` });
  }
  return changes;
}

// ---------- shifts ----------
// Two shifts fill in each day: day 05:00 to 17:00 and night 17:00 to 05:00. The day's own cell holds both together, so
// every formula, report and export keeps working from it; data.shifts keeps what each shift typed.
export type Shift = 'day' | 'night';

/** The shift running at a Saudi time (YYYY-MM-DDTHH:MM). A night counts under the date it starts. */
export function shiftAt(now: string): { date: string; shift: Shift } {
  const hour = Number(now.slice(11, 13));
  const date = hour < 5 ? new Date(Date.parse(`${now.slice(0, 10)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : now.slice(0, 10);
  return { date, shift: hour >= 5 && hour < 17 ? 'day' : 'night' };
}
/** What a shift typed in a cell. Figures entered before there were shifts count as the day shift's. */
export const shiftInput = (data: SheetData, cell: string, shift: Shift) => data.shifts?.[cell]?.[shift] ?? (shift === 'day' ? cellInput(data.cells[cell]) : '');

/** Has anything on this row been entered by shift? */
export const hasShifts = (data: SheetData, row: number) => Object.keys(data.shifts ?? {}).some((a) => parseAddr(a)!.row === row);

/** Both shifts together, as the day's cell holds them: numbers added, notes named by shift. */
export function shiftTotal(day: string, night: string, isNote: boolean): string {
  if (isNote) return [day && `Day: ${day}`, night && `Night: ${night}`].filter(Boolean).join('. ');
  if (!day && !night) return '';
  return String(Math.round((Number(day) + Number(night)) * 1e6) / 1e6);
}
/** Puts what a shift typed into the sheet and works out the day's cell again. */
export function setShift(data: SheetData, cell: string, shift: Shift, typed: string) {
  const L = readLayout(data);
  const p = parseAddr(cell);
  const col = L?.cols.find((c) => c.col === p?.col);
  if (!col || !L!.days.some((d) => d.row === p!.row) || data.cells[cell]?.f != null) throw new Error('cannot be entered by shift');
  const isNote = col.kind === 'note';
  const to = typed.trim();
  if (!isNote && !Number.isFinite(Number(to))) throw new Error('must be a number');
  const both = { day: shiftInput(data, cell, 'day'), night: shiftInput(data, cell, 'night'), [shift]: to };
  const total = shiftTotal(both.day, both.night, isNote);
  const s = data.cells[cell]?.s;
  data.cells[cell] = { ...(s != null ? { s } : {}), ...(total ? { v: isNote ? total : Number(total) } : {}) };
  data.shifts = { ...data.shifts, [cell]: both };
  if (!total) delete data.shifts[cell];
}
