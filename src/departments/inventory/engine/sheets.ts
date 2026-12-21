// Spreadsheet reading for the engine. The artifact read files with SheetJS (XLSX.read + XLSX.utils.sheet_to_json); the
// app reads them with ExcelJS (.xlsx) or a small CSV reader into the same shape, so the artifact's upload code runs as it
// did: a workbook { SheetNames, Sheets } whose sheets sheet_to_json turns into rows.
type Cell = string | number | boolean | Date | null;
export interface Sheet {
  aoa: Cell[][];
}
export interface Workbook {
  SheetNames: string[];
  Sheets: Record<string, Sheet>;
}

function cellValue(v: unknown): Cell {
  if (v == null) return null;
  if (v instanceof Date || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('result' in o) return cellValue(o.result); // formula
    if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return cellValue(o.text); // hyperlink
    if ('error' in o) return null;
  }
  return String(v);
}

function parseCsv(text: string): Cell[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (ch === '"') q = false;
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') row.push(f), (f = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(f);
      rows.push(row);
      row = [];
      f = '';
    } else f += ch;
  }
  if (f || row.length) row.push(f), rows.push(row);
  return rows.map((r) => r.map((s) => (s === '' ? null : /^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : s)));
}

/** Reads an .xlsx or .csv file into a SheetJS-shaped workbook. */
export async function readWorkbook(file: File): Promise<Workbook> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) {
    const text = (await file.text()).replace(/^\ufeff/, '');
    return { SheetNames: ['Sheet1'], Sheets: { Sheet1: { aoa: parseCsv(text) } } };
  }
  if (!name.endsWith('.xlsx')) throw new Error('Choose an .xlsx or .csv file. Save older .xls files as .xlsx first.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const out: Workbook = { SheetNames: [], Sheets: {} };
  for (const ws of wb.worksheets) {
    const aoa: Cell[][] = [];
    let first = 0;
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals = (row.values as unknown[]).slice(1).map(cellValue);
      if (!first && vals.some((v) => v != null && v !== '')) first = n;
      if (first) aoa.push(vals);
    });
    // SheetJS starts a sheet at its first used column too.
    const c0 = Math.min(...aoa.map((r) => r.findIndex((v) => v != null && v !== '')).filter((i) => i >= 0), 0);
    out.SheetNames.push(ws.name);
    out.Sheets[ws.name] = { aoa: aoa.map((r) => r.slice(c0)) };
  }
  return out;
}

/** The parts of SheetJS the artifact uses to read; writing is not used in the app (it has its own Excel export). */
export const XLSX = {
  read(data: unknown): Workbook {
    if (data && typeof data === 'object' && 'SheetNames' in data) return data as Workbook;
    throw new Error('Read the file with readWorkbook first.');
  },
  utils: {
    sheet_to_json(ws: Sheet, opts: { header?: number; defval?: unknown } = {}) {
      const width = Math.max(0, ...ws.aoa.map((r) => r.length));
      const fill = (r: Cell[]) => Array.from({ length: width }, (_, i) => (r[i] === undefined || r[i] === '' ? (opts.defval ?? null) : r[i]));
      if (opts.header === 1) return ws.aoa.map(fill);
      const [head = [], ...rest] = ws.aoa;
      const seen: Record<string, number> = {};
      const keys = Array.from({ length: width }, (_, i) => {
        let k = head[i] == null || head[i] === '' ? '__EMPTY' : String(head[i]);
        if (k in seen) k = `${k}_${++seen[k]}`;
        else seen[k] = 0;
        return k;
      });
      return rest
        .filter((r) => r.some((v) => v != null && v !== ''))
        .map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] === undefined || r[i] === '' ? (opts.defval ?? null) : r[i]])));
    },
  },
};
