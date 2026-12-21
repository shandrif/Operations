// Reads an Oracle report (.xlsx) in the browser the way the artifact did: every sheet, the first row of each as
// headers (trimmed, lower case), cell values as stored. Rows come back aligned to one list of columns.
type Cell = string | number | null;

export async function readReport(file: File): Promise<{ columns: string[]; rows: Cell[][] }> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Choose the report as an .xlsx file.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const columns: string[] = [];
  const rows: Cell[][] = [];
  for (const ws of wb.worksheets) {
    let map: number[] | null = null; // sheet column -> index in columns
    ws.eachRow((row) => {
      const vals = (row.values as unknown[]).slice(1);
      if (!map) {
        map = vals.map((h) => {
          const k = String(h ?? '').trim().toLowerCase();
          if (!k) return -1;
          if (!columns.includes(k)) columns.push(k);
          return columns.indexOf(k);
        });
        return;
      }
      const out: Cell[] = [];
      let any = false;
      vals.forEach((v, i) => {
        const c = map![i];
        if (c == null || c < 0) return;
        let x: unknown = v;
        if (x && typeof x === 'object') {
          if ('result' in x) x = (x as { result: unknown }).result;
          else if ('richText' in x) x = (x as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
          else if ('text' in x) x = (x as { text: unknown }).text;
        }
        if (x instanceof Date) x = x.toISOString().slice(0, 10);
        out[c] = x == null || x === '' ? null : typeof x === 'number' ? x : String(x);
        if (out[c] != null) any = true;
      });
      if (any) rows.push(Array.from({ length: columns.length }, (_, i) => out[i] ?? null));
    });
  }
  return { columns, rows: rows.map((r) => Array.from({ length: columns.length }, (_, i) => r[i] ?? null)) };
}
