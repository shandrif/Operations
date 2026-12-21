// Reads a month's PRODUCTION UPDATES sheet into what the screens show: the columns (blends, REJECTION, IN KG
// ROASTED, GREEN, NOTE), the day rows, the totals table (TOTAL BATCHES, TOTAL ROASTED, TOTAL GREEN, %) and the
// totals below it (espresso, drip, ALL ROASTED ...). Every figure comes from the sheet's own cells and formulas.
import { addr, dayRows, parseAddr, type Cell, type SheetData, type Val } from './sheet';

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
  /^REJECTION$/i.test(label) ? 'rejection' : /ROASTED/i.test(label) ? 'roasted' : /^GREEN$/i.test(label) ? 'green' : /^NOTES?$/i.test(label) ? 'note' : 'blend';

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
