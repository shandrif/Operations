// The weekly report's first sheet, laid out for leadership: the week in one line, the figures that matter with what
// they compare to, what needs attention, the 12-week trend as a chart, the week's detail, and how each figure is made.
// Roastery figures come from worker/week-overview.ts; Warehouse figures from its engine (inventory/export.ts).
import type { Worksheet, Workbook } from 'exceljs';
import type { ExportSheet } from './excel';
import type { Overview } from '../worker/week-overview';
import type { WarehouseWeekly } from './departments/inventory/export';
import { addDays, LOW_DAYS, weekNumber } from '../worker/roastery-calc';

const INK = 'FF1D1B17';
const GREY = 'FF6B6255';
const BEIGE = 'FFF5EDE3';
const LIGHT = 'FFFBF7F1';
const TAN = 'FFD4B38B';
const TEAL = 'FF84C6B2';
const DEEP = 'FF2B8A74';
const RED = 'FFC2564A';
const LINE = 'FFE2D5C3';
const WHITE = 'FFFFFFFF';
const FONT = 'Frutiger LT Arabic 55 Roman';
const FONT_B = 'Frutiger LT Arabic 75 Black';
const TONE = { bad: RED, neutral: GREY, good: DEEP } as const;
const COLS = 12; // the sheet is 12 columns wide (B to M), with a narrow margin either side

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dm = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const dayName = (d: string) => `${DAY[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8, 10))}`;
const n1 = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n0 = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 0 });
const pct = (v: number | null) => (v == null ? '' : `${v >= 0 ? '+' : '−'}${n0(Math.abs(v))}%`);

export interface WeeklyReportData {
  week: string;
  roastery: Overview | null;
  warehouse: WarehouseWeekly | null;
  /** The 12-week chart as a PNG data URL, drawn in the browser from trendSvg(). */
  chart: string | null;
}

/** Week 51 2026 · 13 – 19 Dec 2026 */
export function weekTitle(sunday: string) {
  const { year, week } = weekNumber(sunday);
  const end = new Date(`${sunday}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  const e = end.toISOString().slice(0, 10);
  const from = sunday.slice(5, 7) === e.slice(5, 7) ? String(Number(sunday.slice(8, 10))) : dm(sunday);
  return `Week ${week} ${year} · ${from} – ${dm(e)} ${e.slice(0, 4)}`;
}

// ---------- the chart ----------
export const CHART_W = 1200;
export const CHART_H = 380;

/** The 12-week trend: green coffee roasted per week as bars (this week in deep teal), the plan as a tan mark. */
export function trendSvg(o: Overview): string {
  const W = CHART_W, H = CHART_H, pad = { t: 56, r: 24, b: 44, l: 56 };
  const t = o.trend;
  const max = Math.max(10, ...t.flatMap((x) => [x.green ?? 0, x.plan ?? 0]));
  const tick = max > 40 ? 20 : max > 20 ? 10 : 5;
  const top = Math.ceil(max / tick) * tick;
  const step = (W - pad.l - pad.r) / t.length;
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const font = `font-family="Frutiger LT Arabic, Helvetica, Arial, sans-serif"`;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>`;
  s += `<text x="${pad.l}" y="26" ${font} font-size="20" font-weight="600" fill="#1d1b17">Green coffee roasted per week, tons</text>`;
  s += `<rect x="${W - 330}" y="14" width="14" height="14" rx="3" fill="#2b8a74"/><text x="${W - 310}" y="26" ${font} font-size="15" fill="#6b6255">This week</text>`;
  s += `<rect x="${W - 220}" y="20" width="18" height="3" fill="#a8844f"/><text x="${W - 196}" y="26" ${font} font-size="15" fill="#6b6255">Plan</text>`;
  if (o.avg8 != null) s += `<text x="${W - pad.r}" y="26" ${font} font-size="15" fill="#6b6255" text-anchor="end">8-wk avg ${n1(o.avg8)}</text>`;
  for (let v = 0; v <= top; v += tick) {
    s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#1d1b17" stroke-opacity="0.09"/>`;
    s += `<text x="${pad.l - 10}" y="${y(v) + 5}" ${font} font-size="14" fill="#8a8479" text-anchor="end">${n0(v)}</text>`;
  }
  t.forEach((x, i) => {
    const bx = pad.l + i * step + step * 0.18, bw = step * 0.64;
    const cur = x.week === o.week;
    if (x.green != null) {
      s += `<rect x="${bx}" y="${y(x.green)}" width="${bw}" height="${y(0) - y(x.green)}" rx="4" fill="${cur ? '#2b8a74' : '#d9d3c9'}"/>`;
      s += `<text x="${bx + bw / 2}" y="${y(x.green) - 8}" ${font} font-size="14" fill="${cur ? '#1d1b17' : '#6b6255'}" text-anchor="middle"${cur ? ' font-weight="600"' : ''}>${n1(x.green)}</text>`;
    }
    if (x.plan != null) s += `<rect x="${bx - 4}" y="${y(x.plan) - 1.5}" width="${bw + 8}" height="3" fill="#a8844f"/>`;
    s += `<text x="${bx + bw / 2}" y="${H - 16}" ${font} font-size="14" fill="${cur ? '#1d1b17' : '#8a8479'}" text-anchor="middle"${cur ? ' font-weight="600"' : ''}>W${weekNumber(x.week).week}</text>`;
  });
  return s + '</svg>';
}

/** Draws an SVG into a PNG data URL (browser only). */
export async function svgToPng(svg: string, width = CHART_W, height = CHART_H): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = width * 2;
  c.height = height * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.drawImage(img, 0, 0, width, height);
  return c.toDataURL('image/png');
}

// ---------- the sheet ----------
type Align = 'left' | 'right' | 'center';
interface Col<T> { h: string; span: number; v: (r: T) => string | number | null; fmt?: string; align?: Align; color?: (r: T) => string | undefined; bold?: (r: T) => boolean }

export function weeklySummarySheet(d: WeeklyReportData): ExportSheet {
  return { name: 'Weekly summary', columns: [], rows: [], draw: (ws, wb) => drawSummary(ws, wb, d) };
}

export function drawSummary(ws: Worksheet, wb: Workbook, d: WeeklyReportData) {
  const o = d.roastery;
  const wh = d.warehouse;
  ws.getColumn(1).width = 3;
  for (let c = 2; c <= COLS + 1; c++) ws.getColumn(c).width = 12.5;
  ws.getColumn(COLS + 2).width = 3;
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };

  let r = 1;
  // c is 0-based within the 12 columns
  const cell = (row: number, c: number, c2 = c) => {
    if (c2 > c) ws.mergeCells(row, c + 2, row, c2 + 2);
    return ws.getCell(row, c + 2);
  };
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
  const paint = (row: number, c: number, c2: number, argb: string) => {
    for (let k = c; k <= c2; k++) ws.getCell(row, k + 2).fill = fill(argb);
  };
  const put = (row: number, c: number, c2: number, value: any, font: Partial<import('exceljs').Font>, opts: { align?: Align; wrap?: boolean; fmt?: string; bg?: string; indent?: number } = {}) => {
    if (opts.bg) paint(row, c, c2, opts.bg);
    const x = cell(row, c, c2);
    x.value = value;
    x.font = { name: FONT, size: 10, color: { argb: INK }, ...font };
    x.alignment = { vertical: 'middle', horizontal: opts.align ?? 'left', wrapText: !!opts.wrap, indent: opts.indent };
    if (opts.fmt) x.numFmt = opts.fmt;
    return x;
  };
  const height = (row: number, h: number) => (ws.getRow(row).height = h);
  const gap = (h = 10) => height(r++, h);

  const section = (title: string, sub = '') => {
    gap(18);
    put(r, 0, 5, title, { name: FONT_B, size: 14, bold: true });
    if (sub) put(r, 6, COLS - 1, sub, { size: 9, color: { argb: GREY } }, { align: 'right' });
    for (let k = 0; k < COLS; k++) ws.getCell(r, k + 2).border = { bottom: { style: 'medium', color: { argb: TAN } } };
    height(r++, 24);
    gap(8);
  };

  const tiles = (list: { label: string; value: number | null; unit: string; fmt: string; detail: string; tone?: keyof typeof TONE }[]) => {
    for (let i = 0; i < list.length; i += 4) {
      const row = list.slice(i, i + 4);
      row.forEach((t, k) => {
        const c = k * 3, c2 = c + 2;
        const side = { left: { style: 'thick' as const, color: { argb: WHITE } }, right: { style: 'thick' as const, color: { argb: WHITE } } };
        put(r, c, c2, t.label, { size: 9, color: { argb: GREY } }, { bg: LIGHT, indent: 1 }).border = { ...side, top: { style: 'thick', color: { argb: WHITE } } };
        const v = put(r + 1, c, c2, t.value, { name: FONT_B, size: 20, bold: true }, { bg: LIGHT, indent: 1, fmt: t.fmt });
        v.border = side;
        put(r + 2, c, c2, t.detail, { size: 9, color: { argb: t.tone ? TONE[t.tone] : GREY }, bold: t.tone === 'bad' }, { bg: LIGHT, indent: 1, wrap: true }).border = { ...side, bottom: { style: 'thick', color: { argb: WHITE } } };
      });
      height(r, 20);
      height(r + 1, 32);
      height(r + 2, 30);
      r += 3;
    }
  };

  const bullets = (label: string, items: { tone: keyof typeof TONE; text: string }[]) => {
    if (!items.length) return;
    put(r, 0, COLS - 1, label, { name: FONT_B, size: 10, bold: true, color: { argb: GREY } });
    height(r++, 20);
    for (const it of items) {
      const x = put(r, 0, COLS - 1, null, {}, { wrap: true, indent: 1 });
      x.value = { richText: [{ text: '●  ', font: { name: FONT, size: 11, color: { argb: TONE[it.tone] } } }, { text: it.text, font: { name: FONT, size: 11, color: { argb: INK } } }] };
      height(r++, it.text.length > 120 ? 34 : 20);
    }
    gap(6);
  };

  /** A table at columns c..; returns the row after it. */
  const table = <T,>(row: number, c: number, cols: Col<T>[], rows: T[], empty: string) => {
    let k = c;
    for (const col of cols) {
      const x = put(row, k, k + col.span - 1, col.h, { name: FONT_B, size: 9, bold: true, color: { argb: GREY } }, { align: col.align ?? 'left', wrap: true });
      for (let j = k; j < k + col.span; j++) ws.getCell(row, j + 2).border = { bottom: { style: 'thin', color: { argb: INK } } };
      x.border = { bottom: { style: 'thin', color: { argb: INK } } };
      k += col.span;
    }
    height(row, 22);
    let at = row + 1;
    if (!rows.length) {
      put(at, c, k - 1, empty, { size: 10, color: { argb: GREY } });
      height(at, 20);
      return at + 1;
    }
    rows.forEach((x) => {
      let j = c;
      for (const col of cols) {
        const v = col.v(x);
        put(at, j, j + col.span - 1, v, { size: 10, color: { argb: col.color?.(x) ?? INK }, bold: col.bold?.(x) }, { align: col.align ?? 'left', fmt: col.fmt });
        for (let q = j; q < j + col.span; q++) ws.getCell(at, q + 2).border = { bottom: { style: 'hair', color: { argb: LINE } } };
        j += col.span;
      }
      height(at, 19);
      at++;
    });
    return at;
  };
  /** A text bar, for in-cell bars that show in any spreadsheet app. */
  const bar = (v: number, max: number, width = 22) => (v > 0 && max > 0 ? '█'.repeat(Math.max(1, Math.round((v / max) * width))) : '');

  // ---- header
  put(r, 0, 5, '½M  HALF MILLION', { name: FONT_B, size: 14, bold: true, color: { argb: BEIGE } }, { bg: INK, indent: 1 });
  put(r, 6, COLS - 1, 'Weekly operations report', { size: 10, color: { argb: BEIGE } }, { bg: INK, align: 'right', indent: 1 });
  height(r++, 30);
  gap(12);
  put(r, 0, COLS - 1, weekTitle(d.week), { name: FONT_B, size: 22, bold: true });
  height(r++, 34);
  const depts = [o && 'Roastery', wh && 'Warehouse'].filter(Boolean).join(' and ');
  put(r, 0, COLS - 1, `${depts} · prepared ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} from HM Operations · weeks run Sunday to Saturday`, { size: 10, color: { argb: GREY } });
  height(r++, 18);
  gap(12);

  // ---- the week in one line
  const lines: string[] = [];
  if (o) lines.push(`Roastery: ${o.verdict}`);
  if (wh) {
    const p1 = wh.tiles.find((t) => t.label === 'High priority')?.value ?? 0;
    const so = wh.tiles.find((t) => t.label === 'Stockout risk')?.value ?? 0;
    lines.push(`Warehouse: ${p1 || so ? `${n0(p1 ?? 0)} high-priority items need a decision and ${n0(so ?? 0)} are below minimum cover` : 'every item is within its limits'} (On Hand report of ${dm(wh.asOf)}).`);
  }
  for (const [i, line] of lines.entries()) {
    const x = put(r, 0, COLS - 1, line, { size: 13 }, { bg: BEIGE, wrap: true, indent: 1 });
    x.border = { left: { style: 'thick', color: { argb: DEEP } } };
    height(r++, line.length > 120 ? 40 : 26);
    if (i < lines.length - 1) gap(4);
  }

  // ---- roastery figures
  if (o) {
    section('Roastery', `${dm(o.week)} – ${dm(o.end)}${o.inProgress ? ' · week in progress' : ''}`);
    const outChange = o.output.prev ? ((o.output.tons - o.output.prev) / o.output.prev) * 100 : null;
    const days = o.days.filter((x) => x.green > 0).length;
    tiles([
      { label: 'Green coffee roasted', value: o.green.tons, unit: 't', fmt: '#,##0.0" t"', detail: o.attainment != null ? `${n0(o.attainment)}% of the ${n1(o.plan!)} t plan` : 'No plan entered', tone: o.attainment == null ? undefined : o.attainment >= 95 ? 'good' : 'bad' },
      { label: 'Change vs last week', value: o.change == null ? null : o.change / 100, unit: '%', fmt: '+0%;−0%;0%', detail: o.prevGreen == null ? 'No figure last week' : `Last week ${n1(o.prevGreen)} t`, tone: o.change == null ? undefined : o.change >= 0 ? 'good' : 'bad' },
      { label: 'Roasted out', value: o.roasted, unit: 't', fmt: '#,##0.0" t"', detail: o.loss == null ? 'From the batch sheet' : `${n1(o.loss)}% roast loss` },
      { label: 'Packed output', value: o.output.tons, unit: 't', fmt: '#,##0.0" t"', detail: outChange == null ? 'From daily production' : `${pct(outChange)} vs last week`, tone: outChange == null ? undefined : outChange >= 0 ? 'good' : 'bad' },
      { label: 'Batches roasted', value: o.batches, unit: '', fmt: '#,##0', detail: o.rejectedKg > 0 ? `${n0(o.rejectedKg)} kg rejected` : 'None rejected', tone: o.rejectedKg > 0 ? 'bad' : 'good' },
      { label: 'Roasting days', value: days, unit: '', fmt: '0', detail: o.days.some((x) => x.off) ? `Day off: ${o.days.filter((x) => x.off).map((x) => dayName(x.date)).join(', ')}` : 'No day off recorded' },
      { label: '8-week average', value: o.avg8, unit: 't', fmt: '#,##0.0" t"', detail: o.avg8 && o.green.tons != null ? `This week ${pct(((o.green.tons - o.avg8) / o.avg8) * 100)}` : '' },
      { label: 'B2B this month', value: o.b2b ? o.b2b.pct / 100 : null, unit: '%', fmt: '0%', detail: o.b2b ? `Delivered, with ${n0(o.b2b.elapsed * 100)}% of the month gone` : 'No B2B targets this month', tone: o.b2b ? (o.b2b.pct < o.b2b.elapsed * 100 - 5 ? 'bad' : 'good') : undefined },
    ]);
  }

  // ---- warehouse figures
  if (wh) {
    section('Warehouse', `On Hand report of ${dm(wh.asOf)} · all warehouses`);
    tiles(wh.tiles.map((t) => ({
      label: t.label,
      value: t.unit === '%' && t.value != null ? t.value / 100 : t.value,
      unit: t.unit,
      fmt: t.unit === 'SAR' ? ((t.value ?? 0) >= 1e6 ? '#,##0.0,," M SAR"' : '#,##0," k SAR"') : t.unit === '%' ? '0%' : `#,##0" ${t.unit}"`,
      detail: t.detail,
      tone: t.bad ? ('bad' as const) : undefined,
    })));
  }

  // ---- what needs attention
  section('What needs attention', 'Red: act this week · grey: worth knowing · green: went well');
  if (o) bullets('Roastery', o.insights);
  if (wh) bullets('Warehouse', wh.notes);
  if (!(o?.insights.length || wh?.notes.length)) {
    put(r, 0, COLS - 1, 'Nothing to flag this week', { size: 11, color: { argb: GREY } });
    height(r++, 20);
  }

  if (o) {
    // ---- the chart, then the trend behind it
    section('Roastery trend', 'Last 12 weeks, green coffee roasted against plan');
    if (d.chart) {
      const id = wb.addImage({ base64: d.chart, extension: 'png' });
      // 12 columns of 12.5 characters ≈ 12 × 92 px; keep the drawn ratio.
      const w = 12 * 92;
      ws.addImage(id, { tl: { col: 1, row: r - 1 }, ext: { width: w, height: Math.round((w * CHART_H) / CHART_W) } });
      const rows = Math.ceil((w * CHART_H) / CHART_W / 20);
      for (let k = 0; k < rows; k++) height(r + k, 15);
      r += rows;
      gap(8);
    }
    const tr = [...o.trend].reverse();
    r = table(r, 0, [
      { h: 'Week', span: 1, v: (x) => `W${weekNumber(x.week).week}`, bold: (x) => x.week === o.week },
      { h: 'Dates', span: 2, v: (x) => `${dm(x.week)} – ${dm(addDays(x.week, 6))}`, color: () => GREY },
      { h: 'Green roasted (t)', span: 2, v: (x) => x.green, fmt: '#,##0.0', align: 'right', bold: (x) => x.week === o.week },
      { h: 'Plan (t)', span: 1, v: (x) => x.plan, fmt: '#,##0.0', align: 'right' },
      { h: '% of plan', span: 1, v: (x) => (x.green != null && x.plan ? x.green / x.plan : '—'), fmt: '0%', align: 'right', color: (x) => (x.green != null && x.plan ? (x.green / x.plan >= 0.95 ? DEEP : RED) : undefined) },
      { h: '', span: 5, v: (x) => bar(x.green ?? 0, Math.max(...o.trend.map((t) => Math.max(t.green ?? 0, t.plan ?? 0)))), color: (x) => (x.week === o.week ? DEEP : TEAL) },
    ], tr, 'No weeks recorded');

    // ---- the week, side by side
    section('The week in detail', 'From the batch sheet and daily production');
    const dayMax = Math.max(1, ...o.days.map((x) => x.green));
    const left = table(r, 0, [
      { h: 'Day', span: 1, v: (x) => dayName(x.date) },
      { h: 'Green (t)', span: 1, v: (x) => (x.green ? x.green / 1000 : x.off ? 'Day off' : null), fmt: '#,##0.0', align: 'right', color: (x) => (x.off ? GREY : undefined) },
      { h: 'Roasted (t)', span: 1, v: (x) => (x.roasted ? x.roasted / 1000 : null), fmt: '#,##0.0', align: 'right' },
      { h: '', span: 2, v: (x) => bar(x.green, dayMax, 12), color: () => TEAL },
    ], o.days, 'No days recorded');
    const right = table(r, 6, [
      { h: 'Blend', span: 3, v: (x) => x.label },
      { h: 'Batches', span: 1, v: (x) => x.batches, fmt: '#,##0', align: 'right' },
      { h: 'Share', span: 1, v: (x) => x.share, fmt: '0%', align: 'right' },
      { h: '', span: 1, v: (x) => bar(x.share, o.blends[0]?.share ?? 1, 6), color: () => DEEP },
    ], o.blends.slice(0, 7), 'No batches recorded');
    r = Math.max(left, right);

    gap(14);
    const top = o.products.filter((p) => p.tons > 0 || p.prev > 0).slice(0, 10);
    const stock = o.stock.filter((s) => s.doh != null).slice(0, 10);
    const left2 = table(r, 0, [
      { h: 'Packed by product', span: 3, v: (x) => x.name },
      { h: 'Tons', span: 1, v: (x) => x.tons, fmt: '#,##0.0', align: 'right' },
      { h: 'vs last week', span: 1, v: (x) => (x.prev ? (x.tons - x.prev) / x.prev : null), fmt: '+0%;−0%;0%', align: 'right', color: (x) => (x.prev ? (x.tons >= x.prev ? DEEP : RED) : undefined) },
    ], top, 'No production recorded');
    const right2 = table(r, 6, [
      { h: 'Stock group', span: 3, v: (x) => `${x.name} (${x.kind})` },
      { h: 'On hand', span: 1, v: (x) => x.qty, fmt: '#,##0', align: 'right' },
      { h: 'Unit', span: 1, v: (x) => x.unit, color: () => GREY },
      { h: 'Days on hand', span: 1, v: (x) => x.doh, fmt: '0.0', align: 'right', color: (x) => (x.doh! < LOW_DAYS ? RED : DEEP), bold: (x) => x.doh! < LOW_DAYS },
    ], stock, 'No stock count by the end of this week');
    r = Math.max(left2, right2);

    if (o.orders.length || o.samples.received) {
      gap(14);
      r = table(r, 0, [
        { h: 'Green bean orders due next', span: 6, v: (x) => x.description },
        { h: 'Supplier', span: 3, v: (x) => x.supplier, color: () => GREY },
        { h: 'ETA', span: 2, v: (x) => dm(x.eta) },
        { h: 'Status', span: 1, v: (x) => (x.status === 'on_the_way' ? 'On the way' : 'Ordered') },
      ], o.orders, 'No green bean orders due in the next 7 days');
    }
  }

  // ---- warehouse priority list
  if (wh) {
    section('Warehouse priorities', 'Near stockout or high priority without a decision, highest first');
    r = table(r, 0, [
      { h: 'Code', span: 1, v: (x) => x.code, color: () => GREY },
      { h: 'Item', span: 5, v: (x) => x.name },
      { h: 'Usable stock', span: 2, v: (x) => x.stock, fmt: '#,##0', align: 'right' },
      { h: 'Unit', span: 1, v: (x) => x.unit, color: () => GREY },
      { h: 'Cover (days)', span: 1, v: (x) => x.cover, fmt: '#,##0', align: 'right', color: (x) => (x.near ? RED : undefined), bold: (x) => x.near },
      { h: 'Min (days)', span: 1, v: (x) => x.min, fmt: '#,##0', align: 'right', color: () => GREY },
      { h: 'Priority', span: 1, v: (x) => x.priority, align: 'center', color: (x) => (x.priority === 'P1' ? RED : GREY), bold: (x) => x.priority === 'P1' },
    ], wh.priority.slice(0, 15), 'Nothing near stockout');
    if (wh.priority.length > 15) {
      put(r, 0, COLS - 1, `And ${n0(wh.priority.length - 15)} more: the full list is on the Item status sheet`, { size: 9, color: { argb: GREY } });
      height(r++, 18);
    }
  }

  // ---- how to read it
  section('How to read this report');
  const defs: [string, string][] = [];
  if (o)
    defs.push(
      ['Green coffee roasted', 'Green beans put into the roasters, from the daily batch sheet (PRODUCTION UPDATES). Weekly tons typed on the Weekly report tab are used when entered.'],
      ['Plan and % of plan', 'Planned tons for the week, typed on the Weekly report tab. 95% or more shows green.'],
      ['Roasted out and roast loss', 'Weight coming out of the roasters. Roast loss = 1 − roasted ÷ green; around 16–18% is normal.'],
      ['Packed output', 'Daily production quantities × kg per unit, as entered on the Production tab.'],
      ['Days on hand', `Stock ÷ the group's monthly target × 30, from the latest count by the end of the week. Under ${LOW_DAYS} days shows red.`],
      ['B2B this month', 'Completed against required for the month, compared with how much of the month has gone.'],
    );
  if (wh)
    defs.push(
      ['Stock value and healthy stock', 'Usable stock at cost across all warehouses, and the share of that value within each item\'s minimum and maximum.'],
      ['Tied-up capital and stagnant stock', 'Value above maximum stock, and value that is idle, spoiling or expired.'],
      ['Stockout risk and cover', 'Cover = (usable stock + incoming) ÷ daily use. Stockout risk means cover is below the item\'s minimum days.'],
      ['Priority', 'The warehouse\'s priority score: P1 is the highest. High priority counts P1 items with no decision yet.'],
    );
  for (const [k, v] of defs) {
    put(r, 0, 2, k, { name: FONT_B, size: 9, bold: true }, { wrap: true });
    put(r, 3, COLS - 1, v, { size: 9, color: { argb: GREY } }, { wrap: true });
    height(r++, v.length > 105 ? 28 : 18);
  }
  gap(10);
  put(r, 0, COLS - 1, 'The sheets after this one hold every figure behind the summary, for each department.', { size: 9, color: { argb: GREY } });
}


/** The summary sheet for one week: Roastery always, Warehouse when its data is passed in. */
export async function buildWeeklySummary(sunday: string, today: string, warehouse: WarehouseWeekly | null): Promise<ExportSheet> {
  const { api } = await import('./api');
  const { overview } = await api<{ overview: Overview }>(`/roastery/weeks/${sunday}/overview?today=${today}`);
  let chart: string | null = null;
  try {
    chart = await svgToPng(trendSvg(overview));
  } catch {
    chart = null; // the trend table below the chart still has every figure
  }
  return weeklySummarySheet({ week: sunday, roastery: overview, warehouse, chart });
}
