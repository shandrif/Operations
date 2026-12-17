// The 'Inventory Count ' layout as a file: read an upload in the browser, or download a blank template.
// Title in A1, shares in row 5, totals in row 6, headers in row 7, items from row 8. Columns: A code, B name, C unit,
// D average cost, then qty and value for each location (E/F, G/H, ...), then total qty.
import { fmtMonth } from '@/format';
import { parseCountSheet, qtyColumn, type CountData, type Location } from './types';

/** A cell as a plain value: a formula's result, rich text joined, a hyperlink's text. */
function plain(v: unknown): unknown {
  if (v == null || typeof v !== 'object' || v instanceof Date) return v;
  const o = v as Record<string, unknown>;
  if ('result' in o) return plain(o.result);
  if ('formula' in o || 'sharedFormula' in o) return null;
  if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
  if ('text' in o) return plain(o.text);
  if ('error' in o) return String(o.error);
  return null;
}

/** Read the first sheet that has the count's header row. */
export async function readCountFile(file: File, locations: Location[]) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(await file.arrayBuffer());
  } catch {
    return { items: [], errors: ['This file could not be read. Save it as an Excel workbook (.xlsx) and try again.'], sheet: '' };
  }
  let last = { items: [] as ReturnType<typeof parseCountSheet>['items'], errors: ['The workbook has no sheets.'], sheet: '' };
  for (const ws of wb.worksheets) {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const cells: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => (cells[c - 1] = plain(cell.value)));
      rows[n - 1] = cells;
    });
    const parsed = { ...parseCountSheet(rows, locations.length), sheet: ws.name };
    if (parsed.items.length || !parsed.errors[0]?.startsWith('No header')) return parsed;
    last = parsed;
  }
  return last;
}

const col = (n: number) => {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** A template in the sheet's layout for a month, listing the given month's items and costs with blank quantities. */
export async function downloadTemplate(month: string, base: CountData) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HM Operations';
  const ws = wb.addWorksheet('Inventory Count', { views: [{ state: 'frozen', ySplit: 7, xSplit: 2 }] });
  const locs = base.locations;
  const totalCol = qtyColumn(locs.length); // the column after the last value column
  const first = 8;
  const last = Math.max(first + base.items.length - 1, first);
  const [y, m] = month.split('-').map(Number);
  const endDay = new Date(y, m, 0).getDate();

  ws.mergeCells(1, 1, 4, totalCol + 1);
  ws.getCell('A1').value = `Physical Count All Warehouses ${String(endDay).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
  ws.getCell('A1').font = { bold: true, size: 16 };
  ws.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };

  const head = ws.getRow(7);
  ['New SKU', 'Item name', 'Unit', 'Average Cost'].forEach((h, i) => (head.getCell(i + 1).value = h));
  locs.forEach((l, k) => {
    const q = qtyColumn(k) + 1;
    head.getCell(q).value = `Physical #WH ${l.name}`;
    head.getCell(q + 1).value = `Value ${l.name}`;
    const qc = col(q - 1);
    const vc = col(q);
    ws.getCell(6, q).value = { formula: `SUM(${vc}${first}:${vc}${last})` };
    ws.getCell(5, q).value = { formula: `IF(${col(totalCol)}6=0,0,${qc}6/${col(totalCol)}6)` };
    ws.getCell(5, q).numFmt = '0.00%';
    ws.getCell(6, q).numFmt = '#,##0.00';
    ws.getColumn(q).width = 14;
    ws.getColumn(q + 1).width = 14;
    ws.getColumn(q + 1).numFmt = '#,##0.00';
  });
  head.getCell(totalCol + 1).value = 'Total Warehouse Stock';
  head.font = { bold: true };
  head.alignment = { wrapText: true, vertical: 'middle' };
  head.height = 32;
  ws.getCell(6, totalCol + 1).value = { formula: locs.map((_, k) => `${col(qtyColumn(k))}6`).join('+') };
  ws.getCell(6, totalCol + 1).numFmt = '#,##0.00';
  ws.getCell(5, totalCol + 1).value = { formula: locs.map((_, k) => `${col(qtyColumn(k))}5`).join('+') };
  ws.getCell(5, totalCol + 1).numFmt = '0.00%';

  base.items.forEach((it, i) => {
    const r = ws.getRow(first + i);
    r.getCell(1).value = it.code;
    r.getCell(2).value = it.name;
    r.getCell(3).value = it.unit;
    r.getCell(4).value = it.avg_cost;
    locs.forEach((_, k) => {
      const q = qtyColumn(k);
      r.getCell(q + 2).value = { formula: `${col(q)}${first + i}*D${first + i}` };
    });
    r.getCell(totalCol + 1).value = { formula: `SUM(${locs.map((_, k) => `${col(qtyColumn(k))}${first + i}`).join(',')})` };
  });
  ws.getColumn(1).width = 14;
  ws.getColumn(2).width = 44;
  ws.getColumn(3).width = 7;
  ws.getColumn(4).width = 12;
  ws.getColumn(totalCol + 1).width = 14;

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = `HM Inventory count template ${fmtMonth(month)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
