// HM-branded Excel export. ExcelJS is loaded only when someone exports.
import { evaluate, type SheetData } from '../worker/sheet';

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | Date | boolean | null | undefined;
  width?: number;
  format?: string | ((row: T) => string | undefined); // Excel number format, e.g. '#,##0.00' or 'dd-mmm-yyyy'
}

export interface ExportSheet<T = any> {
  name: string;
  columns: ExportColumn<T>[];
  rows: T[];
  raw?: SheetData; // a sheet written cell for cell as it is, formulas and colours included, instead of rows
  draw?: (ws: import('exceljs').Worksheet, wb: import('exceljs').Workbook) => void; // a sheet with its own layout, like the weekly report's summary
}

const INK = 'FF1D1B17';
const BEIGE = 'FFF5EDE3';
const TAN = 'FFD4B38B';
const LIGHT = 'FFFBF7F1';
const FONT = 'Frutiger LT Arabic 55 Roman';
const FONT_HEAD = 'Frutiger LT Arabic 75 Black';

export async function exportWorkbook(fileTitle: string, subtitle: string, sheets: ExportSheet[]) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HM Operations';
  wb.created = new Date();

  for (const sheet of sheets) {
    if (sheet.draw) {
      sheet.draw(wb.addWorksheet(sheet.name.slice(0, 31), { views: [{ showGridLines: false }], properties: { tabColor: { argb: 'FF2B8A74' } } }), wb);
      continue;
    }
    if (sheet.raw) {
      writeRaw(wb.addWorksheet(sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)), sheet.raw);
      continue;
    }
    const ws = wb.addWorksheet(sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), {
      views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
      properties: { tabColor: { argb: TAN } },
    });
    const n = Math.max(sheet.columns.length, 1);

    // Row 1: brand bar. Row 2: report title + date. Row 3: spacer. Row 4: headers.
    ws.mergeCells(1, 1, 1, n);
    const brand = ws.getCell(1, 1);
    brand.value = '½M  HALF MILLION';
    brand.font = { name: FONT_HEAD, bold: true, size: 14, color: { argb: BEIGE } };
    brand.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
    brand.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(1).height = 30;

    ws.mergeCells(2, 1, 2, n);
    const title = ws.getCell(2, 1);
    title.value = `${fileTitle} — ${sheet.name}   ·   ${subtitle}   ·   Exported ${new Date().toLocaleString('en-GB')}`;
    title.font = { name: FONT, size: 10, color: { argb: 'FF6B6255' } };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BEIGE } };
    title.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 6;

    const header = ws.getRow(4);
    sheet.columns.forEach((col, i) => {
      const cell = header.getCell(i + 1);
      cell.value = col.header;
      cell.font = { name: FONT_HEAD, bold: true, size: 11, color: { argb: INK } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TAN } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = { bottom: { style: 'medium', color: { argb: INK } } };
      ws.getColumn(i + 1).width = col.width ?? Math.min(Math.max(col.header.length + 4, 12), 50);
    });
    header.height = 24;

    sheet.rows.forEach((r, idx) => {
      const row = ws.getRow(5 + idx);
      sheet.columns.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        const v = col.value(r);
        // Excel has no time zones: store the time as the user sees it locally.
        cell.value = v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 60000) : v === undefined ? null : (v as any);
        cell.font = { name: FONT, size: 10, color: { argb: INK } };
        const fmt = typeof col.format === 'function' ? col.format(r) : col.format;
        if (fmt) cell.numFmt = fmt;
        if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2D5C3' } } };
      });
    });

    if (sheet.rows.length) {
      ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + sheet.rows.length, column: n } };
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const stamp = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `HM ${fileTitle} ${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Writes a stored sheet back as Excel had it: values, dates, formulas with their results, fills, fonts, borders,
// merged cells, column widths and row heights.
function writeRaw(ws: import('exceljs').Worksheet, data: SheetData) {
  const results = evaluate(data.cells);
  for (const [a, c] of Object.entries(data.cells)) {
    const cell = ws.getCell(a);
    if (c.f != null) {
      const r = results.get(a);
      cell.value = { formula: c.f, result: typeof r === 'object' && r ? { error: r.err } : (r ?? undefined) } as any;
    } else if (c.d != null) cell.value = new Date(`${c.d}T00:00:00Z`);
    else if (c.v != null) cell.value = c.v;
    const st = c.s != null ? data.styles[c.s] : undefined;
    if (!st) continue;
    if (st.bg) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${st.bg}` } };
    cell.font = { name: 'Calibri', size: st.sz ?? 11, bold: !!st.b, color: { argb: `FF${st.fg ?? '000000'}` } };
    if (st.h || st.va || st.wrap) cell.alignment = { horizontal: st.h, vertical: st.va === 'center' ? 'middle' : st.va, wrapText: !!st.wrap };
    const side = (s?: string) => (s ? { style: s as any } : undefined);
    if (st.bl || st.br || st.bt || st.bb) cell.border = { left: side(st.bl), right: side(st.br), top: side(st.bt), bottom: side(st.bb) };
    if (st.fmt) cell.numFmt = st.fmt;
  }
  for (const m of data.merges) ws.mergeCells(m);
  for (const [k, w] of Object.entries(data.cols)) ws.getColumn(k).width = w;
  for (const [k, h] of Object.entries(data.rows)) ws.getRow(Number(k)).height = h;
}
