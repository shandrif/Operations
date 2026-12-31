// A small spreadsheet, enough to hold the roastery's PRODUCTION UPDATES sheets exactly: cells hold numbers, text,
// dates or formulas, and formulas use what the workbook uses (cell references, ranges, SUM, + - * / and brackets),
// worked out the way Excel does. Shared by the Worker and the screen.

export interface Cell {
  v?: number | string; // a typed number or text
  d?: string; // a typed date, YYYY-MM-DD
  f?: string; // a formula, without the leading =
  s?: number; // index into SheetData.styles
}
export interface Style {
  bg?: string; // fill, hex RRGGBB
  fg?: string; // font colour
  b?: 1; // bold
  sz?: number; // font size in points
  h?: 'left' | 'center' | 'right';
  va?: 'top' | 'center' | 'bottom';
  wrap?: 1;
  bl?: string; // border styles: thin, medium, thick, ...
  br?: string;
  bt?: string;
  bb?: string;
  fmt?: string; // number format: General, 0.00, d-mmm-yy
}
export interface SheetData {
  cells: Record<string, Cell>;
  styles: Style[];
  merges: string[]; // like "B1:X2"
  cols: Record<string, number>; // width in characters, by column letter
  rows: Record<string, number>; // height in points, by row number
  maxRow: number;
  maxCol: number;
  shifts?: Record<string, { day: string; night: string }>; // what each shift typed, by cell; the cell itself holds both together
  askDrip?: string; // a blend's column letter, while nobody has said yet whether it counts in the sheet's drip totals
}
export type Err = { err: string };
export type Val = number | string | null | Err;

export const MAX_ROW = 200;
export const MAX_COL = 60;

// ---------- addresses ----------
export function colNum(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
}
export function colName(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const ADDR = /^([A-Z]{1,3})([1-9]\d*)$/;
export function parseAddr(a: string): { col: number; row: number } | null {
  const m = ADDR.exec(a);
  return m ? { col: colNum(m[1]), row: Number(m[2]) } : null;
}
export const addr = (col: number, row: number) => `${colName(col)}${row}`;

// ---------- formulas ----------
type Node =
  | { k: 'num'; n: number }
  | { k: 'ref'; a: string }
  | { k: 'range'; a: string; b: string }
  | { k: 'sum'; args: Node[] }
  | { k: 'neg'; x: Node }
  | { k: 'op'; op: '+' | '-' | '*' | '/'; l: Node; r: Node };

const TOKEN = /\s*(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|SUM\(|[-+*/(),])/iy;

export class FormulaError extends Error {}

export function parseFormula(src: string): Node {
  const toks: string[] = [];
  TOKEN.lastIndex = 0;
  let pos = 0;
  while (pos < src.length) {
    if (!src.slice(pos).trim()) break;
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m) throw new FormulaError(`Cannot read the formula near "${src.slice(pos).trim().slice(0, 12)}".`);
    toks.push(m[1].toUpperCase().replace(/\$/g, ''));
    pos = TOKEN.lastIndex;
  }
  let i = 0;
  const peek = () => toks[i];
  const take = (t?: string) => {
    if (t && toks[i] !== t) throw new FormulaError(toks[i] ? `Expected "${t}" before "${toks[i]}".` : `The formula is missing "${t}".`);
    return toks[i++];
  };
  const expr = (): Node => {
    let l = term();
    while (peek() === '+' || peek() === '-') l = { k: 'op', op: take() as '+' | '-', l, r: term() };
    return l;
  };
  const term = (): Node => {
    let l = unary();
    while (peek() === '*' || peek() === '/') l = { k: 'op', op: take() as '*' | '/', l, r: unary() };
    return l;
  };
  const unary = (): Node => {
    if (peek() === '-') return take(), { k: 'neg', x: unary() };
    if (peek() === '+') return take(), unary();
    return primary(false);
  };
  const primary = (inSum: boolean): Node => {
    const t = peek();
    if (t === undefined) throw new FormulaError('The formula ends too early.');
    if (t === '(') {
      take();
      const x = expr();
      take(')');
      return x;
    }
    if (t === 'SUM(') {
      take();
      const args: Node[] = [];
      if (peek() !== ')') {
        do args.push(peek()?.includes(':') ? primary(true) : expr());
        while (peek() === ',' && take());
      }
      take(')');
      return { k: 'sum', args };
    }
    if (/^[A-Z]/.test(t)) {
      take();
      const [a, b] = t.split(':');
      if (!parseAddr(a) || (b && !parseAddr(b))) throw new FormulaError(`"${t}" is not a cell.`);
      if (b) {
        if (!inSum) throw new FormulaError(`A range like ${t} can only be used inside SUM.`);
        return { k: 'range', a, b };
      }
      return { k: 'ref', a };
    }
    if (/^[\d.]/.test(t)) {
      take();
      return { k: 'num', n: Number(t) };
    }
    throw new FormulaError(`Unexpected "${t}" in the formula.`);
  };
  if (!toks.length) throw new FormulaError('The formula is empty.');
  const node = expr();
  if (i < toks.length) throw new FormulaError(`Unexpected "${toks[i]}" in the formula.`);
  return node;
}

// ---------- working out values ----------
const isErr = (v: Val): v is Err => typeof v === 'object' && v !== null;
const DAY_MS = 86_400_000;
// Excel stores a date as days since 30 Dec 1899.
export const dateSerial = (iso: string) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / DAY_MS);

export function evaluate(cells: Record<string, Cell>): Map<string, Val> {
  const out = new Map<string, Val>();
  const parsed = new Map<string, Node | Err>();
  const busy = new Set<string>();

  const raw = (a: string): Val => {
    const c = cells[a];
    if (!c) return null;
    if (c.f != null) return value(a);
    if (c.d != null) return dateSerial(c.d);
    return c.v ?? null;
  };
  const value = (a: string): Val => {
    if (out.has(a)) return out.get(a)!;
    const c = cells[a];
    if (!c || c.f == null) return raw(a);
    if (busy.has(a)) return { err: '#CYCLE!' };
    busy.add(a);
    let node = parsed.get(a);
    if (!node) {
      try {
        node = parseFormula(c.f);
      } catch {
        node = { err: '#NAME?' };
      }
      parsed.set(a, node);
    }
    let v: Val = 'err' in node ? node : top(node);
    if (typeof v === 'number' && !Number.isFinite(v)) v = { err: '#NUM!' };
    busy.delete(a);
    out.set(a, v);
    return v;
  };
  // A formula that is only a reference shows what the cell holds (an empty cell shows 0).
  const top = (n: Node): Val => (n.k === 'ref' ? (raw(n.a) ?? 0) : num(n));
  const asNum = (v: Val): number | Err => {
    if (isErr(v)) return v;
    if (v === null || v === '') return 0;
    if (typeof v === 'number') return v;
    const t = v.trim();
    return t && Number.isFinite(Number(t)) ? Number(t) : { err: '#VALUE!' };
  };
  const num = (n: Node): number | Err => {
    switch (n.k) {
      case 'num':
        return n.n;
      case 'ref':
        return asNum(raw(n.a));
      case 'range':
        return { err: '#VALUE!' };
      case 'neg': {
        const x = num(n.x);
        return isErr(x) ? x : -x;
      }
      case 'op': {
        const l = num(n.l);
        if (isErr(l)) return l;
        const r = num(n.r);
        if (isErr(r)) return r;
        if (n.op === '+') return l + r;
        if (n.op === '-') return l - r;
        if (n.op === '*') return l * r;
        return r === 0 ? { err: '#DIV/0!' } : l / r;
      }
      case 'sum': {
        let total = 0;
        for (const arg of n.args) {
          // References and ranges add only the numbers in them; text and empty cells are skipped.
          if (arg.k === 'ref' || arg.k === 'range') {
            const a = parseAddr(arg.a)!;
            const b = parseAddr(arg.k === 'range' ? arg.b : arg.a)!;
            for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++)
              for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
                const v = raw(addr(c, r));
                if (isErr(v)) return v;
                if (typeof v === 'number') total += v;
              }
          } else {
            const v = num(arg);
            if (isErr(v)) return v;
            total += v;
          }
        }
        return total;
      }
    }
  };

  for (const [a, c] of Object.entries(cells)) if (c.f != null) value(a);
  return out;
}

// ---------- typing into a cell ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// What the cell box shows while editing: the formula with its =, or the typed value.
export function cellInput(c: Cell | undefined): string {
  if (!c) return '';
  if (c.f != null) return `=${c.f}`;
  if (c.d != null) return c.d;
  return c.v == null ? '' : String(c.v);
}
// Reads what was typed, like Excel: =... is a formula, a number is a number, a date in a date cell is a date.
export function readInput(text: string, isDateCell: boolean): Omit<Cell, 's'> | null {
  const t = text.trim();
  if (!t) return null;
  if (t.startsWith('=')) {
    const f = t.slice(1).trim();
    parseFormula(f);
    // Every cell a typed formula points at must be inside the sheet, so a huge range can't freeze the page.
    for (const m of f.toUpperCase().matchAll(/\$?([A-Z]+)\$?(\d+)/g)) {
      const p = parseAddr(m[1] + m[2]);
      if (!p || p.col > MAX_COL || p.row > MAX_ROW) throw new FormulaError(`${m[1]}${m[2]} is outside the sheet`);
    }
    return { f };
  }
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return { v: Number(t) };
  if (isDateCell) {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    const dmy = /^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2}|\d{4})$/.exec(t);
    const mon = dmy ? MONTHS.indexOf(dmy[2].toLowerCase()) + 1 : 0;
    const d = iso ? isoDate(+iso[1], +iso[2], +iso[3]) : dmy && mon ? isoDate(dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3], mon, +dmy[1]) : null;
    if (d) return { d };
  }
  return { v: text };
}
function isoDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    : null;
}

// ---------- showing a value ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Shows a value with the cell's number format. General shows as many digits as fit the column, up to 11 characters.
export function display(v: Val, fmt: string | undefined, widthChars: number): string {
  if (v === null) return '';
  if (isErr(v)) return v.err;
  if (typeof v === 'string') return v;
  if (fmt === 'd-mmm-yy') {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * DAY_MS);
    return `${dt.getUTCDate()}-${MON[dt.getUTCMonth()]}-${String(dt.getUTCFullYear()).slice(2)}`;
  }
  if (fmt === '0.00') return v.toFixed(2);
  return general(v, Math.max(1, Math.min(11, Math.floor(widthChars))));
}
function general(v: number, limit: number): string {
  if (Number.isInteger(v) && String(v).length <= Math.max(limit, 11)) return String(v);
  for (let p = 10; p >= 1; p--) {
    const s = String(Number(v.toPrecision(p)));
    if (s.length <= limit && !s.includes('e')) return s;
  }
  return String(Math.round(v));
}

// ---------- the day rows ----------
// Where the days are: the date column, and the rows from the first date down to the row before the first text in
// the date column (TOTAL BATCHES). Short months keep their empty day rows, as in the sheet.
export function dayRows(data: SheetData): { dateCol: number; first: number; last: number } | null {
  const dated = Object.entries(data.cells).filter(([, c]) => c.d != null).map(([a]) => parseAddr(a)!);
  if (!dated.length) return null;
  const dateCol = Math.min(...dated.map((p) => p.col));
  const first = Math.min(...dated.filter((p) => p.col === dateCol).map((p) => p.row));
  let last = first;
  while (last < data.maxRow && typeof data.cells[addr(dateCol, last + 1)]?.v !== 'string') last++;
  return { dateCol, first, last };
}

// ---------- starting a new month ----------
const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export const tabName = (month: string) => `${MON[+month.slice(5, 7) - 1]} ${month.slice(2, 4)}`;
// The next month's sheet, the way the team makes one: a copy of the last sheet with the same formulas, columns and
// colours, the day rows emptied, the dates moved to the new month and the month in the title changed.
export function newMonth(prev: SheetData, month: string): SheetData {
  const rows = dayRows(prev);
  if (!rows) throw new Error('The last sheet has no dates to follow.');
  const { dateCol, first, last } = rows;
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: Record<string, Cell> = {};
  for (const [a, c] of Object.entries(prev.cells)) {
    const p = parseAddr(a)!;
    const inDays = p.row >= first && p.row <= last;
    if (inDays && p.col === dateCol) {
      const day = p.row - first + 1;
      cells[a] = day <= days ? { ...c, d: `${month}-${String(day).padStart(2, '0')}`, v: undefined } : stripValue(c);
    } else if (inDays && c.f == null) cells[a] = stripValue(c);
    else if (p.row < first && typeof c.v === 'string') cells[a] = { ...c, v: c.v.replace(new RegExp(`\\b(${MONTH_NAMES.join('|')})(\\s+)\\d{4}`, 'i'), `${MONTH_NAMES[m - 1]}$2${y}`) };
    else cells[a] = c;
  }
  for (let r = first; r <= Math.min(last, first + days - 1); r++) if (!cells[addr(dateCol, r)]) cells[addr(dateCol, r)] = { d: `${month}-${String(r - first + 1).padStart(2, '0')}` };
  for (const a of Object.keys(cells)) if (Object.keys(cells[a]).every((k) => cells[a][k as keyof Cell] === undefined)) delete cells[a];
  for (const c of Object.values(cells)) for (const k of Object.keys(c) as (keyof Cell)[]) if (c[k] === undefined) delete c[k];
  const { shifts: _, ...rest } = prev;
  return { ...rest, cells };
}
function stripValue(c: Cell): Cell {
  return c.s != null ? { s: c.s } : {};
}
