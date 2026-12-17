// Stock & logistics formulas, copied from the Warehouse workbook's 'Logistics vs. Sales', 'Stock &logistic Value',
// '2025' and Sheet9 (logistics invoice) sheets. Shared by the API and the screens. Inputs are stored; everything
// here is worked out. A missing input or a zero divisor gives an empty figure, never 0 or #DIV/0!.

export const VAT_RATE = 0.15;
/** Cost per branch per day divides the month by 30, as the sheet does. */
export const DAYS_PER_MONTH = 30;

/** The inputs kept per month. */
export interface MonthInput {
  month: string;
  sales: number | null;
  logistics_cost: number | null;
  ship_cost: number | null;
  budget_old: number | null;
  budget_new: number | null;
  closing_stock: number | null;
  branches: number | null;
  purchases: number | null;
  note: string;
}

export const MONTH_FIELDS = ['sales', 'logistics_cost', 'ship_cost', 'budget_old', 'budget_new', 'closing_stock', 'branches', 'purchases'] as const;
export type MonthField = (typeof MONTH_FIELDS)[number];

export const emptyMonth = (month: string): MonthInput => ({
  month,
  sales: null,
  logistics_cost: null,
  ship_cost: null,
  budget_old: null,
  budget_new: null,
  closing_stock: null,
  branches: null,
  purchases: null,
  note: '',
});

/** A month has data when any input is filled in. */
export const hasData = (m: MonthInput | null | undefined) => !!m && (MONTH_FIELDS.some((f) => m[f] != null) || !!m.note);

export function prevMonth(month: string) {
  const [y, mo] = month.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

type N = number | null | undefined;
const div = (a: N, b: N) => (a == null || b == null || b === 0 ? null : a / b);
const sub = (a: N, b: N) => (a == null || b == null ? null : a - b);

export function monthStats(m: MonthInput, prev: MonthInput | null | undefined) {
  const total_cost = m.logistics_cost != null && m.ship_cost != null ? m.logistics_cost + m.ship_cost : null;
  const cost_per_branch = div(m.logistics_cost, m.branches);
  const before = prev?.closing_stock ?? null;
  const stock_change = sub(m.closing_stock, before);
  const avg_inventory = before != null && m.closing_stock != null ? (before + m.closing_stock) / 2 : null;
  const cogs = m.purchases != null && before != null && m.closing_stock != null ? before + m.purchases - m.closing_stock : null;
  return {
    /** Logistics cost ÷ sales. */
    logistics_pct: div(m.logistics_cost, m.sales),
    /** Logistics + shipping cost, and that ÷ sales ('ALL Logistics Costs vs Sales'). */
    total_cost,
    total_pct: div(total_cost, m.sales),
    /** Actual − approved budget: positive is over budget. */
    variance: sub(m.logistics_cost, m.budget_new),
    utilisation: div(m.logistics_cost, m.budget_new),
    utilisation_old: div(m.logistics_cost, m.budget_old),
    cost_per_branch,
    cost_per_branch_day: cost_per_branch == null ? null : cost_per_branch / DAYS_PER_MONTH,
    /** Closing stock vs the month before (January compares with the December before). */
    stock_change,
    stock_growth: div(stock_change, before),
    stock_pct: div(m.closing_stock, m.sales),
    /** RM turns: COGS = beginning stock (previous closing) + purchases − closing; turnover = COGS ÷ average inventory. */
    cogs,
    avg_inventory,
    turnover: div(cogs, avg_inventory),
  };
}
export type MonthStats = ReturnType<typeof monthStats>;

export interface YearRow { month: string; input: MonthInput | null; stats: MonthStats }

/** The twelve months of a year with their figures, each compared with the month before (from all months given). */
export function yearRows(months: MonthInput[], year: string): YearRow[] {
  const by = new Map(months.map((m) => [m.month, m]));
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const input = by.get(month) ?? null;
    return { month, input, stats: monthStats(input ?? emptyMonth(month), by.get(prevMonth(month))) };
  });
}

const vals = (xs: N[]) => xs.filter((x): x is number => x != null);
const avg = (xs: N[]) => {
  const v = vals(xs);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const sum = (xs: N[]) => {
  const v = vals(xs);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};

/** The sheets' Average and Total rows, over the months that have the figure (the sheets mixed ranges). */
export function yearSummary(rows: YearRow[]) {
  const i = (f: MonthField) => rows.map((r) => r.input?.[f]);
  const s = <K extends keyof MonthStats>(k: K) => rows.map((r) => r.stats[k]);
  return {
    sales_avg: avg(i('sales')),
    sales_total: sum(i('sales')),
    logistics_avg: avg(i('logistics_cost')),
    logistics_total: sum(i('logistics_cost')),
    logistics_pct_avg: avg(s('logistics_pct')),
    ship_avg: avg(i('ship_cost')),
    total_cost_avg: avg(s('total_cost')),
    total_pct_avg: avg(s('total_pct')),
    budget_old_total: sum(i('budget_old')),
    budget_new_total: sum(i('budget_new')),
    variance_total: sum(s('variance')),
    utilisation_avg: avg(s('utilisation')),
    utilisation_old_avg: avg(s('utilisation_old')),
    cost_per_branch_avg: avg(s('cost_per_branch')),
    cost_per_branch_day_avg: avg(s('cost_per_branch_day')),
    closing_stock_avg: avg(i('closing_stock')),
    stock_pct_avg: avg(s('stock_pct')),
    purchases_total: sum(i('purchases')),
    cogs_total: sum(s('cogs')),
    avg_inventory_avg: avg(s('avg_inventory')),
    /** The sheet adds up the monthly turns. */
    turns_total: sum(s('turnover')),
  };
}

// ---------- logistics invoice lines (Sheet9) ----------

export interface LineInput { trips: number; unit_price: number }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Cost excl. VAT = trips × price per truck; VAT 15%; incl. VAT. In SAR, to the halala. */
export function lineAmounts(l: LineInput) {
  const ex_vat = round2(l.trips * l.unit_price);
  const vat = round2(ex_vat * VAT_RATE);
  return { ex_vat, vat, inc_vat: round2(ex_vat + vat) };
}

export function invoiceTotals(lines: LineInput[]) {
  return lines.reduce(
    (t, l) => {
      const a = lineAmounts(l);
      return { trips: t.trips + l.trips, ex_vat: round2(t.ex_vat + a.ex_vat), vat: round2(t.vat + a.vat), inc_vat: round2(t.inc_vat + a.inc_vat) };
    },
    { trips: 0, ex_vat: 0, vat: 0, inc_vat: 0 },
  );
}
