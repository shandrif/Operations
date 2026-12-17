// Reads the first sheet of an uploaded spreadsheet (.ods or .xlsx) into rows of text, in the browser.
// An .ods cell gives the text shown in it. The team types dates day first (2/12/2026 is 2 December), but the
// spreadsheet app may have stored them month first (12 February), so the shown text is the one to trust.
// An .xlsx real date cell comes back as YYYY-MM-DD.

const MAX_COLUMNS = 60;
const MAX_ROWS = 5000;

export async function readSheetFile(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.ods')) return readOds(file);
  if (name.endsWith('.xlsx')) return readXlsx(file);
  throw new Error('Choose an .ods or .xlsx file.');
}

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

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
      const v = row.getCell(i).value;
      cells.push(v instanceof Date ? iso(v) : row.getCell(i).text.trim());
    }
    rows.push(cells);
  });
  return rows;
}

async function readOds(file: File) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = await zip.file('content.xml')?.async('string');
  if (!xml) throw new Error('This does not look like an .ods file.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
  const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
  const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
  const table = doc.getElementsByTagNameNS(TABLE, 'table')[0];
  if (!table) throw new Error('The file has no sheets.');
  const rows: string[][] = [];
  for (const row of Array.from(table.getElementsByTagNameNS(TABLE, 'table-row'))) {
    const cells: string[] = [];
    for (const c of Array.from(row.children)) {
      if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') continue;
      const repeat = Math.min(Number(c.getAttributeNS(TABLE, 'number-columns-repeated') ?? 1) || 1, MAX_COLUMNS - cells.length);
      const shown = Array.from(c.getElementsByTagNameNS(TEXT, 'p')).map((p) => p.textContent ?? '').join(' ').trim();
      const value = shown || (c.getAttributeNS(OFFICE, 'date-value') ?? '').slice(0, 10);
      for (let i = 0; i < repeat; i++) cells.push(value);
      if (cells.length >= MAX_COLUMNS) break;
    }
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    rows.push(cells);
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}
