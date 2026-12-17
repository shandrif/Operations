import { describe, expect, it } from 'vitest';
import { latestMonth, lineTable, monthKey, reconcile, VAT_RATE, yearTable, type Fig, type Line, type LineMonth } from './b2b-calc';

const item = (id: number, name: string, active = 1, sort_order = id) => ({ id, name, active, sort_order });
const fig = (id: number, month: string, qty: number | null, net_sales: number | null): Fig => ({ id, month, qty, net_sales });

describe('monthKey', () => {
  it('builds YYYY-MM for month index 0..11', () => {
    expect(monthKey('2026', 0)).toBe('2026-01');
    expect(monthKey('2026', 11)).toBe('2026-12');
  });
});

describe('yearTable', () => {
  // Real 'B2B' customer block figures (Ninja Retail Company and Kimart, Jan and Mar 2026).
  const items = [item(1, 'Ninja Retail Company'), item(2, 'Keemart Trading Limited'), item(3, 'Old customer', 0), item(4, 'Quiet active customer')];
  const figs = [
    fig(1, '2026-01', 41584, 712345.5),
    fig(1, '2026-03', 28648, 500000),
    fig(2, '2026-03', 3016, 100000.25),
    fig(2, '2026-04', null, null), // a blank cell row, e.g. a note only
    fig(3, '2025-12', 5, 50), // another year: ignored
    fig(1, '2027-01', 9, 9),
  ];
  const t = yearTable(items, figs, '2026');

  it('lists active rows and inactive rows only when they have figures that year', () => {
    expect(t.rows.map((r) => r.item.id)).toEqual([1, 2, 4]);
  });

  it('copies N = SUM(B:M) and AB = SUM(P:AA), blanks counting as 0', () => {
    const ninja = t.rows[0];
    expect(ninja.qty[0]).toBe(41584);
    expect(ninja.qty[1]).toBeNull(); // blank stays blank
    expect(ninja.qty_total).toBe(41584 + 28648);
    expect(ninja.sales_total).toBeCloseTo(1212345.5, 6);
    expect(t.rows[2].qty_total).toBe(0);
  });

  it('copies the Grand Total row and leaves months nobody entered blank', () => {
    expect(t.totals.qty[0]).toBe(41584);
    expect(t.totals.qty[2]).toBe(28648 + 3016);
    expect(t.totals.qty[1]).toBeNull();
    expect(t.totals.qty_total).toBe(41584 + 28648 + 3016);
    expect(t.totals.sales_total).toBeCloseTo(1312345.75, 6);
  });

  it('copies O = N/N$98 and AC = AB/AB$98 (share of total)', () => {
    expect(t.rows[0].qty_share).toBeCloseTo((41584 + 28648) / (41584 + 28648 + 3016), 12);
    expect(t.rows[1].sales_share).toBeCloseTo(100000.25 / 1312345.75, 12);
    expect(t.rows.reduce((s, r) => s + (r.sales_share ?? 0), 0)).toBeCloseTo(1, 12);
  });

  it('copies AD = AB * 1.15 (with VAT)', () => {
    expect(VAT_RATE).toBe(0.15);
    expect(t.rows[0].with_vat).toBeCloseTo(1212345.5 * 1.15, 6);
    // The sheet's grand total: AB98 22,366,115.39 -> AD98 25,721,032.69
    const big = yearTable([item(1, 'All')], [fig(1, '2026-01', 1, 22366115.39)], '2026');
    expect(big.totals.with_vat).toBeCloseTo(25721032.69, 1);
  });

  it('gives an empty share, not 0 or an error, when the total is zero', () => {
    const z = yearTable([item(1, 'A')], [fig(1, '2026-01', 0, 0)], '2026');
    expect(z.rows[0].qty_share).toBeNull();
    expect(z.rows[0].sales_share).toBeNull();
  });

  it('keeps negatives (returns and credit notes) in the totals', () => {
    const n = yearTable([item(1, 'A')], [fig(1, '2026-11', 10, 915.65), fig(1, '2026-12', -30, -915.65)], '2026');
    expect(n.rows[0].qty_total).toBe(-20);
    expect(n.rows[0].sales_total).toBeCloseTo(0, 9);
  });

  it('orders rows by sort order, then name', () => {
    const o = yearTable([item(2, 'B', 1, 1), item(1, 'A', 1, 1), item(3, 'C', 1, 0)], [], '2026');
    expect(o.rows.map((r) => r.item.name)).toEqual(['C', 'A', 'B']);
  });
});

describe('reconcile', () => {
  it('flags months where the product view and the customer view disagree (the May/Jun 397 unit gap)', () => {
    const products = yearTable([item(1, 'P')], [fig(1, '2026-05', 148536, 1784113.2), fig(1, '2026-06', 166876, 1949101), fig(1, '2026-07', 10, 5)], '2026');
    const customers = yearTable([item(1, 'C')], [fig(1, '2026-05', 148933, 1784113.2), fig(1, '2026-06', 166479, 1949101), fig(1, '2026-07', 10, 5.001)], '2026');
    expect(reconcile(products.totals, customers.totals)).toEqual([
      { month: 4, qty: -397, sales: 0 },
      { month: 5, qty: 397, sales: 0 },
    ]);
  });

  it('ignores months only one side has entered', () => {
    const a = yearTable([item(1, 'P')], [fig(1, '2026-01', 5, 5)], '2026');
    const b = yearTable([item(1, 'C')], [], '2026');
    expect(reconcile(a.totals, b.totals)).toEqual([]);
  });
});

describe('latestMonth', () => {
  it('is the latest month that has a figure', () => {
    expect(latestMonth([{ month: '2026-03' }, { month: '2026-12' }, { month: '2025-12' }])).toBe('2026-12');
    expect(latestMonth([])).toBeNull();
  });
});

describe('lineTable', () => {
  // Real 'B2B Sales' rows: Ninja's Ethiopian 250g (row 3), Ninja's Colombian 250g (row 10), i9's Uganda (row 37).
  const lines: Line[] = [
    { id: 1, customer_id: 1, product_id: 10, total_sales: 2462008.3893, sales_through: '2026-08-17' },
    { id: 2, customer_id: 1, product_id: 11, total_sales: 1070377.613, sales_through: '2026-08-17' },
    { id: 3, customer_id: 2, product_id: 12, total_sales: 47044, sales_through: '2026-08-17' },
    { id: 4, customer_id: 3, product_id: 10, total_sales: null, sales_through: null },
  ];
  const q = (line_id: number, vals: number[]): LineMonth[] => vals.map((qty, i) => ({ line_id, month: monthKey('2026', i), qty }));
  const months = [
    ...q(1, [20436, 1464, 15104, 26028, 16584, 13889, 7234, 5328]),
    ...q(2, [9456, 756, 7332, 10572, 7092, 3126, 8412, 0]),
    ...q(3, [0, 0, 0, 0, 0, 0, -1, 0]),
    { line_id: 9, month: '2026-01', qty: 999 }, // not one of these lines
  ];
  const t = lineTable(lines, months, '2026');

  it('copies P = SUM(D:O) per line, sorted by Total QTY descending like the sheet', () => {
    expect(t.rows.map((r) => r.line.id)).toEqual([1, 2, 4, 3]);
    expect(t.rows[0].qty_total).toBe(106067);
    expect(t.rows[0].qty[8]).toBeNull(); // Sep blank
    // P37 is a hardcoded 0 in the sheet; the app sums the months, so -1.
    expect(t.rows.find((r) => r.line.id === 3)!.qty_total).toBe(-1);
  });

  it('copies R = line qty / SUMIF(customer) and S = line qty / grand total', () => {
    const ninjaTotal = 106067 + 46746;
    expect(t.rows[0].pct_customer).toBeCloseTo(106067 / ninjaTotal, 12);
    expect(t.rows[0].pct_grand).toBeCloseTo(106067 / (ninjaTotal - 1), 12);
    // i9: the customer's qty totals -1, so -1 / -1
    expect(t.rows.find((r) => r.line.id === 3)!.pct_customer).toBe(1);
    // a customer whose lines total 0 gets an empty share
    expect(t.rows.find((r) => r.line.id === 4)!.pct_customer).toBeNull();
  });

  it('copies the Grand Total row (month qty, total qty, total net sales)', () => {
    expect(t.totals.qty[0]).toBe(20436 + 9456);
    expect(t.totals.qty[11]).toBeNull();
    expect(t.totals.qty_total).toBe(106067 + 46746 - 1);
    expect(t.totals.total_sales).toBeCloseTo(2462008.3893 + 1070377.613 + 47044, 6);
  });

  it('gives per-customer subtotals for the drill-down', () => {
    expect(t.customers.get(1)).toEqual({ qty_total: 152813, total_sales: 2462008.3893 + 1070377.613 });
    expect(t.customers.get(2)?.qty_total).toBe(-1);
  });
});
