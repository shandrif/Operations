// B2B sales formulas, copied from the Warehouse workbook's 'B2B' and 'B2B Sales' sheets. Shared by the API, the
// screen and the export. Inputs are stored; totals, shares and VAT are worked out here. A zero divisor gives an
// empty figure, never 0 or #DIV/0!.

export const VAT_RATE = 0.15;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** 'YYYY-MM' for month index 0..11 of a year. */
export const monthKey = (year: string, i: number) => `${year}-${String(i + 1).padStart(2, '0')}`;

/** One stored month of a customer or a product ('B2B' sheet). Blank cells are null. */
export interface Fig {
  id: number;
  month: string;
  qty: number | null;
  net_sales: number | null;
  note?: string;
}
export interface Named {
  id: number;
  name: string;
  active: number;
  sort_order: number;
}

type Cells = (number | null)[];
const blank = (): Cells => Array(12).fill(null);
const add = (cells: Cells, i: number, v: number | null) => {
  if (v != null) cells[i] = (cells[i] ?? 0) + v;
};
const sum = (cells: Cells) => cells.reduce<number>((s, v) => s + (v ?? 0), 0);
const div = (a: number, b: number) => (b === 0 ? null : a / b);
const monthIndex = (month: string, year: string) => (month.slice(0, 4) === year ? Number(month.slice(5, 7)) - 1 : -1);

/**
 * One block of the 'B2B' sheet (by product or by customer) for a year: monthly qty and net sales per row,
 * N/AB row totals, O/AC share of total, AD with VAT, and the Grand Total row.
 * Rows: every active item, plus removed items that have figures that year.
 */
export function yearTable<T extends Named>(items: T[], figs: Fig[], year: string) {
  const byId = new Map<number, { qty: Cells; sales: Cells; has: boolean }>();
  for (const f of figs) {
    const i = monthIndex(f.month, year);
    if (i < 0) continue;
    const cur = byId.get(f.id) ?? { qty: blank(), sales: blank(), has: false };
    add(cur.qty, i, f.qty);
    add(cur.sales, i, f.net_sales);
    cur.has = true;
    byId.set(f.id, cur);
  }
  const shown = items
    .filter((it) => it.active || byId.has(it.id))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const totals = { qty: blank(), sales: blank(), qty_total: 0, sales_total: 0, with_vat: 0 };
  const base = shown.map((item) => {
    const d = byId.get(item.id) ?? { qty: blank(), sales: blank(), has: false };
    d.qty.forEach((v, i) => add(totals.qty, i, v));
    d.sales.forEach((v, i) => add(totals.sales, i, v));
    return { item, qty: d.qty, sales: d.sales, qty_total: sum(d.qty), sales_total: sum(d.sales), has_data: d.has };
  });
  totals.qty_total = sum(totals.qty);
  totals.sales_total = sum(totals.sales);
  totals.with_vat = totals.sales_total * (1 + VAT_RATE);
  const rows = base.map((r) => ({
    ...r,
    qty_share: div(r.qty_total, totals.qty_total),
    sales_share: div(r.sales_total, totals.sales_total),
    with_vat: r.sales_total * (1 + VAT_RATE),
  }));
  return { rows, totals };
}
export type YearTable<T extends Named = Named> = ReturnType<typeof yearTable<T>>;
export type Totals = YearTable['totals'];

/**
 * The two blocks of the 'B2B' sheet are the same sales pivoted two ways, so their monthly totals should match.
 * Months where both sides have figures and they differ (by a unit, or by a halala of sales).
 */
export function reconcile(products: Totals, customers: Totals) {
  const out: { month: number; qty: number; sales: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const pq = products.qty[i], cq = customers.qty[i], ps = products.sales[i], cs = customers.sales[i];
    if ((pq == null && ps == null) || (cq == null && cs == null)) continue;
    const qty = (pq ?? 0) - (cq ?? 0);
    const sales = Math.round(((ps ?? 0) - (cs ?? 0)) * 100) / 100;
    if (Math.abs(qty) >= 0.5 || Math.abs(sales) >= 0.01) out.push({ month: i, qty, sales: Math.abs(sales) < 0.01 ? 0 : sales });
  }
  return out;
}

/** The latest month that has a figure, or null. */
export const latestMonth = (rows: { month: string }[]) => rows.reduce<string | null>((m, r) => (m == null || r.month > m ? r.month : m), null);

/** One line of the 'B2B Sales' sheet: a customer's product for a year, with its period net sales. */
export interface Line {
  id: number;
  customer_id: number;
  product_id: number;
  total_sales: number | null;
  sales_through: string | null;
}
export interface LineMonth {
  line_id: number;
  month: string;
  qty: number;
}

/**
 * The 'B2B Sales' sheet for a year: P = SUM(D:O) per line, R = line qty / the customer's qty (SUMIF),
 * S = line qty / grand total, the Grand Total row, sorted by Total QTY descending like the sheet.
 * customers: per-customer qty and net sales subtotals, for the drill-down.
 */
export function lineTable<L extends Line>(lines: L[], months: LineMonth[], year: string) {
  const qtyOf = new Map<number, Cells>();
  for (const m of months) {
    const i = monthIndex(m.month, year);
    if (i < 0) continue;
    const cells = qtyOf.get(m.line_id) ?? blank();
    add(cells, i, m.qty);
    qtyOf.set(m.line_id, cells);
  }
  const customers = new Map<number, { qty_total: number; total_sales: number }>();
  const totals = { qty: blank(), qty_total: 0, total_sales: 0 };
  const base = lines.map((line) => {
    const qty = qtyOf.get(line.id) ?? blank();
    const qty_total = sum(qty);
    qty.forEach((v, i) => add(totals.qty, i, v));
    totals.total_sales += line.total_sales ?? 0;
    const c = customers.get(line.customer_id) ?? { qty_total: 0, total_sales: 0 };
    c.qty_total += qty_total;
    c.total_sales += line.total_sales ?? 0;
    customers.set(line.customer_id, c);
    return { line, qty, qty_total };
  });
  totals.qty_total = sum(totals.qty);
  const rows = base
    .map((r) => ({ ...r, pct_customer: div(r.qty_total, customers.get(r.line.customer_id)!.qty_total), pct_grand: div(r.qty_total, totals.qty_total) }))
    .sort((a, b) => b.qty_total - a.qty_total || a.line.id - b.line.id);
  return { rows, totals, customers };
}
export type LineTable<L extends Line = Line> = ReturnType<typeof lineTable<L>>;
