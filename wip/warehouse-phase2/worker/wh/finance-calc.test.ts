import { describe, expect, it } from 'vitest';
import { emptyMonth, invoiceTotals, lineAmounts, monthStats, prevMonth, yearRows, yearSummary, type MonthInput } from './finance-calc';

const m = (month: string, v: Partial<MonthInput>): MonthInput => ({ ...emptyMonth(month), ...v });

// Real figures from the Warehouse workbook (Logistics vs. Sales, Stock &logistic Value, 2025).
const dec25 = m('2025-12', { sales: 56555034, logistics_cost: 749500, branches: 85, closing_stock: 42071976.6660939 });
const jan26 = m('2026-01', {
  sales: 54534673.58,
  logistics_cost: 727100,
  ship_cost: 569016.88,
  budget_old: 732846,
  budget_new: 704296.4347826086,
  branches: 87,
  closing_stock: 40483698.27124933,
  purchases: 20000000,
});
const feb26 = m('2026-02', { sales: 45238667, logistics_cost: 716200, budget_old: 732846, budget_new: 704296.4347826086, closing_stock: 37355464.52001169, purchases: 16000000 });

describe('prevMonth', () => {
  it('steps back a month, across the year boundary', () => {
    expect(prevMonth('2026-03')).toBe('2026-02');
    expect(prevMonth('2026-01')).toBe('2025-12');
  });
});

describe('monthStats', () => {
  it('copies the Logistics vs. Sales formulas', () => {
    const s = monthStats(jan26, dec25);
    expect(s.logistics_pct).toBeCloseTo(0.013332801908741159, 12); // D3 = C3/B3
    expect(s.variance).toBeCloseTo(22803.565217391355, 6); // J3 = I3 - H3
    expect(s.utilisation).toBeCloseTo(1.0323777944785848, 12); // K3 = I3/H3
    expect(s.utilisation_old).toBeCloseTo(0.9921593349762433, 12); // M3 = I3/G3
    expect(s.total_cost).toBeCloseTo(1296116.88, 6); // J19 = H19 + I19
    expect(s.total_pct).toBeCloseTo(0.02376684034055238, 12); // K19 = J19/G19
    expect(s.cost_per_branch).toBeCloseTo(8357.471264367816, 8); // S15 = O15/R15
    expect(s.cost_per_branch_day).toBeCloseTo(278.5823754789272, 8); // T15 = S15/30
  });

  it('copies the stock value formulas, comparing January with the December before', () => {
    const s = monthStats(jan26, dec25);
    expect(s.stock_change).toBeCloseTo(-1588278.3948445693, 6); // '2025'!F14
    expect(s.stock_growth).toBeCloseTo(-0.03775145644926576, 12); // '2025'!G14
    expect(s.stock_pct).toBeCloseTo(0.7423478607946833, 12); // J2 = E2/I2
  });

  it('works out RM turns from the previous closing stock, purchases and closing stock', () => {
    const s = monthStats(feb26, jan26);
    expect(s.cogs).toBeCloseTo(40483698.27124933 + 16000000 - 37355464.52001169, 6);
    expect(s.avg_inventory).toBeCloseTo((40483698.27124933 + 37355464.52001169) / 2, 6);
    expect(s.turnover).toBeCloseTo(0.49148, 4); // G36, which used rounded stock values
  });

  it('leaves a figure empty when an input is missing or would divide by zero, instead of 0 or #DIV/0!', () => {
    const s = monthStats(m('2026-10', { logistics_cost: 860400, closing_stock: 34852860.32, branches: 0 }), null);
    expect(s.logistics_pct).toBeNull();
    expect(s.total_cost).toBeNull();
    expect(s.variance).toBeNull();
    expect(s.utilisation).toBeNull();
    expect(s.cost_per_branch).toBeNull();
    expect(s.stock_change).toBeNull();
    expect(s.stock_growth).toBeNull();
    expect(s.stock_pct).toBeNull();
    expect(s.cogs).toBeNull();
    expect(s.turnover).toBeNull();
    expect(monthStats(m('2026-12', { budget_new: 942641.43 }), null).variance).toBeNull();
  });
});

describe('yearRows and yearSummary', () => {
  const rows = yearRows([dec25, jan26, feb26], '2026');
  it('gives twelve months, each compared with the month before', () => {
    expect(rows.map((r) => r.month)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(rows[0].stats.stock_change).toBeCloseTo(-1588278.3948445693, 6);
    expect(rows[1].stats.stock_change).toBeCloseTo(-3128233.7512376383, 6);
    expect(rows[2].input).toBeNull();
  });
  it('averages only the months that have data and totals budgets, actuals and variance', () => {
    const y = yearSummary(rows);
    expect(y.sales_avg).toBeCloseTo((54534673.58 + 45238667) / 2, 4);
    expect(y.logistics_total).toBe(727100 + 716200);
    expect(y.budget_old_total).toBe(732846 * 2);
    expect(y.variance_total).toBeCloseTo(22803.565217391355 + 11903.565217391355, 6);
    expect(y.utilisation_avg).toBeCloseTo((1.0323777944785848 + 1.016901356629848) / 2, 10);
    expect(y.ship_avg).toBe(569016.88);
    expect(y.purchases_total).toBe(36000000);
    expect(y.turns_total).toBeCloseTo((rows[0].stats.turnover ?? 0) + (rows[1].stats.turnover ?? 0), 10);
    expect(y.closing_stock_avg).toBeCloseTo((40483698.27124933 + 37355464.52001169) / 2, 4);
  });
  it('gives empty averages for a year with no data', () => {
    const y = yearSummary(yearRows([], '2027'));
    expect(y.sales_avg).toBeNull();
    expect(y.logistics_total).toBeNull();
    expect(y.utilisation_avg).toBeNull();
  });
});

describe('invoice lines', () => {
  it('works out excl. VAT = trips × price per truck, VAT 15% and incl. VAT, like Sheet9', () => {
    expect(lineAmounts({ trips: 7, unit_price: 11000 })).toEqual({ ex_vat: 77000, vat: 11550, inc_vat: 88550 });
    expect(lineAmounts({ trips: 1, unit_price: 1100 })).toEqual({ ex_vat: 1100, vat: 165, inc_vat: 1265 });
  });
  it('adds up the month', () => {
    expect(invoiceTotals([{ trips: 7, unit_price: 11000 }, { trips: 30, unit_price: 1100 }, { trips: 4, unit_price: 2500 }])).toEqual({
      trips: 41,
      ex_vat: 120000,
      vat: 18000,
      inc_vat: 138000,
    });
    expect(invoiceTotals([])).toEqual({ trips: 0, ex_vat: 0, vat: 0, inc_vat: 0 });
  });
});
