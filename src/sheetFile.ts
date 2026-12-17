// Reads the first sheet of an uploaded spreadsheet (.ods or .xlsx) into rows of text, in the browser, as the cells show
// them. The team types dates day first (2/12/2026 is 2 December), but the spreadsheet app may have stored them month
// first (12 February), so a date comes back as the text shown in the cell, for parseDate to read day first.

const MAX_COLUMNS = 60;
const MAX_ROWS = 5000;

export async function readSheetFile(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.ods')) return readOds(file);
  if (name.endsWith('.xlsx')) return readXlsx(file);
  throw new Error('Choose an .ods or .xlsx file.');
}

// Excel's built-in short date and date-time, as ExcelJS reports them: shown in the computer's own date order.
const BUILT_IN = new Set(['mm-dd-yy', 'm/d/yy "h":mm', 'm/d/yy h:mm']);

/**
 * A date cell of an .xlsx file. A cell formatted month first in numbers (m/d/yyyy) shows the month first, so the same
 * mix-up can happen as in .ods and the shown text is given. Any other format, including Excel's built-in short date
 * (mm-dd-yy in ExcelJS, shown in the computer's own order) and month names, gives the stored date as YYYY-MM-DD.
 */
export function xlsxDate(d: Date, numFmt: string | undefined): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const fmt = (numFmt ?? '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/"[^"]*"/g, '')
    .toLowerCase();
  if (!BUILT_IN.has(numFmt ?? '') && /^\W*m{1,2}[^a-z]+d/.test(fmt)) return `${m}/${day}/${y}`;
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

async function readXlsx(file: File) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('The file has no sheets.');
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    if (rows.length >= MAX_ROWS) return;
    const cells: string[] = [];
    for (let i = 1; i <= Math.min(row.cellCount, MAX_COLUMNS); i++) {
      const cell = row.getCell(i);
      let v: unknown = cell.value;
      if (v && typeof v === 'object' && 'result' in v) v = (v as { result: unknown }).result; // a formula: its result
      cells.push(v instanceof Date ? xlsxDate(v, cell.numFmt) : v === cell.value ? cell.text.trim() : String(v ?? '').trim());
    }
    rows.push(cells);
  });
  return rows;
}

const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const count = (el: Element, name: string) => Math.max(1, Number(el.getAttributeNS(TABLE, name)) || 1);

/** Reads content.xml of an .ods file. Comments are left out, and a merged cell's text fills every cell it covers. */
export function readOdsXml(xml: string): string[][] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const table = doc.getElementsByTagNameNS(TABLE, 'table')[0];
  if (!table) throw new Error('The file has no sheets.');
  const rows: string[][] = [];
  const merged = new Map<number, { text: string; lastRow: number }>(); // column -> text of the merge covering it
  let empty = 0; // empty rows waiting, added only if a row with text follows
  for (const row of Array.from(table.getElementsByTagNameNS(TABLE, 'table-row'))) {
    const cells: string[] = [];
    const at = rows.length + empty; // this row's index
    for (const c of Array.from(row.children)) {
      if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') continue;
      const repeat = Math.min(count(c, 'number-columns-repeated'), MAX_COLUMNS - cells.length);
      if (c.localName === 'covered-table-cell') {
        for (let i = 0; i < repeat; i++) {
          const m = merged.get(cells.length); // each covered column has its own merge
          cells.push(m && at <= m.lastRow ? m.text : '');
        }
        if (cells.length >= MAX_COLUMNS) break;
        continue;
      }
      const shown = Array.from(c.children)
        .filter((p) => p.namespaceURI === TEXT && p.localName === 'p')
        .map((p) => p.textContent ?? '')
        .join(' ')
        .trim();
      const value = shown || (c.getAttributeNS(OFFICE, 'date-value') ?? '').slice(0, 10);
      const spanRows = count(c, 'number-rows-spanned');
      const spanCols = count(c, 'number-columns-spanned');
      if (value && (spanRows > 1 || spanCols > 1))
        for (let k = 0; k < spanCols; k++)
          merged.set(cells.length + k, {
            text: value,
            lastRow: at + spanRows - 1,
          });
      for (let i = 0; i < repeat; i++) cells.push(value);
      if (cells.length >= MAX_COLUMNS) break;
    }
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    const repeatRows = count(row, 'number-rows-repeated');
    if (!cells.length) {
      empty += repeatRows;
      continue;
    }
    for (; empty > 0 && rows.length < MAX_ROWS; empty--) rows.push([]);
    empty = 0;
    for (let i = 0; i < repeatRows && rows.length < MAX_ROWS; i++) rows.push([...cells]);
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}

async function readOds(file: File) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = await zip.file('content.xml')?.async('string');
  if (!xml) throw new Error('This does not look like an .ods file.');
  return readOdsXml(xml);
}
