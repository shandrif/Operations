// Stock & logistics export, in the layouts of the workbook's 'Logistics vs. Sales', '2025' (closing stock history),
// 'Number of RM turns' block and Sheet9 (logistics invoice). The chosen month picks the year and the invoice month.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { fmtMonth } from '@/format';
import { invoiceTotals, lineAmounts, monthName, monthStats, prevMonth, yearRows, yearSummary, type InvoiceLine, type MonthStats, type MonthsData } from './types';

const SAR = '#,##0';
const SAR2 = '#,##0.00';
const PCT = '0.00%';
const PCT1 = '0.0%';
const asDate = (m: string) => new Date(`${m}-01T00:00:00`);

export async function sheets(month: string): Promise<ExportSheet[]> {
  const year = month.slice(0, 4);
  const [d, inv] = await Promise.all([
    api<MonthsData>('/warehouse/finance/months'),
    api<{ lines: InvoiceLine[] }>(`/warehouse/finance/lines?month=${month}`),
  ]);
  const rows = yearRows(d.months, year);
  const y = yearSummary(rows);

  // ---- Logistics vs. Sales: one row per month of the year, then Average and Total rows
  type LRow = { label: string; sales: number | null; logistics: number | null; ship: number | null; budget_old: number | null; budget_new: number | null; branches: number | null } & Partial<MonthStats>;
  const lrows: LRow[] = rows.map((r) => ({
    label: monthName(r.month),
    sales: r.input?.sales ?? null,
    logistics: r.input?.logistics_cost ?? null,
    ship: r.input?.ship_cost ?? null,
    budget_old: r.input?.budget_old ?? null,
    budget_new: r.input?.budget_new ?? null,
    branches: r.input?.branches ?? null,
    ...r.stats,
  }));
  lrows.push({
    label: 'Average',
    sales: y.sales_avg,
    logistics: y.logistics_avg,
    ship: y.ship_avg,
    budget_old: null,
    budget_new: null,
    branches: null,
    logistics_pct: y.logistics_pct_avg,
    total_cost: y.total_cost_avg,
    total_pct: y.total_pct_avg,
    utilisation: y.utilisation_avg,
    utilisation_old: y.utilisation_old_avg,
    cost_per_branch: y.cost_per_branch_avg,
    cost_per_branch_day: y.cost_per_branch_day_avg,
  });
  lrows.push({ label: 'Total', sales: y.sales_total, logistics: y.logistics_total, ship: null, budget_old: y.budget_old_total, budget_new: y.budget_new_total, branches: null, variance: y.variance_total });
  const logistics: ExportSheet<LRow> = {
    name: `Logistics vs sales ${year}`,
    rows: lrows,
    columns: [
      { header: `Month ${year}`, value: (r) => r.label, width: 10 },
      { header: 'Sales (SAR)', value: (r) => r.sales, format: SAR2, width: 16 },
      { header: 'Logistics cost (SAR)', value: (r) => r.logistics, format: SAR2, width: 16 },
      { header: '% of sales', value: (r) => r.logistics_pct, format: PCT, width: 11 },
      { header: 'Shipping cost (SAR)', value: (r) => r.ship, format: SAR2, width: 16 },
      { header: 'Total cost (SAR)', value: (r) => r.total_cost, format: SAR2, width: 16 },
      { header: 'All costs % of sales', value: (r) => r.total_pct, format: PCT, width: 12 },
      { header: 'Budget old (SAR)', value: (r) => r.budget_old, format: SAR2, width: 16 },
      { header: 'Approved budget (SAR)', value: (r) => r.budget_new, format: SAR2, width: 16 },
      { header: 'Variance (SAR)', value: (r) => r.variance, format: SAR2, width: 15 },
      { header: '% utilisation', value: (r) => r.utilisation, format: PCT1, width: 12 },
      { header: '% of old budget', value: (r) => r.utilisation_old, format: PCT1, width: 12 },
      { header: 'Branches', value: (r) => r.branches, format: SAR, width: 10 },
      { header: 'Cost / branch (monthly)', value: (r) => r.cost_per_branch, format: SAR2, width: 14 },
      { header: 'Cost / branch (daily)', value: (r) => r.cost_per_branch_day, format: SAR2, width: 14 },
    ],
  };

  // ---- Closing stock history, like the '2025' sheet: every month with a value, then the average
  const by = new Map(d.months.map((m) => [m.month, m]));
  type SRow = { month: string | null; value: number | null; note: string; sales: number | null } & Partial<MonthStats>;
  const srows: SRow[] = d.months
    .filter((m) => m.closing_stock != null && m.month <= `${year}-12`)
    .map((m) => ({ month: m.month, value: m.closing_stock, note: m.note, sales: m.sales, ...monthStats(m, by.get(prevMonth(m.month))) }));
  const avg = (xs: (number | null | undefined)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  srows.push({ month: null, value: avg(srows.map((r) => r.value)), note: '', sales: avg(srows.map((r) => r.sales)), stock_pct: avg(srows.map((r) => r.stock_pct)) });
  const stock: ExportSheet<SRow> = {
    name: 'Closing stock value',
    rows: srows,
    columns: [
      { header: 'Month', value: (r) => (r.month ? asDate(r.month) : 'Average'), format: 'mmm-yyyy', width: 12 },
      { header: 'Closing stock value', value: (r) => r.value, format: SAR2, width: 18 },
      { header: 'Change vs previous month (SAR)', value: (r) => r.stock_change, format: SAR2, width: 18 },
      { header: '% growth', value: (r) => r.stock_growth, format: PCT, width: 10 },
      { header: 'Notes', value: (r) => r.note, width: 36 },
      { header: 'Sales', value: (r) => r.sales, format: SAR2, width: 16 },
      { header: '%', value: (r) => r.stock_pct, format: PCT1, width: 9 },
    ],
  };

  // ---- Number of RM turns: months of the year with purchases
  type TRow = { label: string; begin: number | null; purchases: number | null; closing: number | null } & Partial<MonthStats>;
  const trows: TRow[] = rows
    .filter((r) => r.input?.purchases != null)
    .map((r) => ({ label: monthName(r.month), begin: by.get(prevMonth(r.month))?.closing_stock ?? null, purchases: r.input!.purchases, closing: r.input!.closing_stock, ...r.stats }));
  trows.push({ label: `${trows.length} months`, begin: null, purchases: y.purchases_total, closing: null, cogs: y.cogs_total, avg_inventory: y.avg_inventory_avg, turnover: y.turns_total });
  const turns: ExportSheet<TRow> = {
    name: 'RM turns',
    rows: trows,
    columns: [
      { header: 'Month', value: (r) => r.label, width: 10 },
      { header: 'Beginning stock', value: (r) => r.begin, format: SAR, width: 16 },
      { header: 'Purchases', value: (r) => r.purchases, format: SAR, width: 16 },
      { header: 'Closing stock', value: (r) => r.closing, format: SAR, width: 16 },
      { header: 'COGS', value: (r) => r.cogs, format: SAR, width: 16 },
      { header: 'Avg. inventory', value: (r) => r.avg_inventory, format: SAR, width: 16 },
      { header: 'Turnover', value: (r) => r.turnover, format: '0.000', width: 10 },
    ],
  };

  // ---- the chosen month's logistics invoice, like Sheet9
  type IRow = { sl: number | string; description: string; branches: number | null; trips: number | null; price: number | null; ex_vat: number; vat: number; inc_vat: number };
  const irows: IRow[] = inv.lines.map((l, i) => ({ sl: i + 1, description: l.description, branches: l.branches, trips: l.trips, price: l.unit_price, ...lineAmounts(l) }));
  const t = invoiceTotals(inv.lines);
  if (irows.length) irows.push({ sl: 'Total before discount', description: '', branches: null, trips: null, price: null, ex_vat: t.ex_vat, vat: t.vat, inc_vat: t.inc_vat });
  const invoice: ExportSheet<IRow> = {
    name: `Logistics invoice ${month}`,
    rows: irows,
    columns: [
      { header: 'Sl', value: (r) => r.sl, width: 8 },
      { header: `Description (${fmtMonth(month)})`, value: (r) => r.description, width: 60 },
      { header: 'Number of branches', value: (r) => r.branches, format: SAR, width: 11 },
      { header: 'Total truck / trip', value: (r) => r.trips, format: '#,##0.##', width: 11 },
      { header: 'Price one truck', value: (r) => r.price, format: SAR2, width: 13 },
      { header: 'Cost excl. VAT', value: (r) => r.ex_vat, format: SAR2, width: 14 },
      { header: 'VAT 15%', value: (r) => r.vat, format: SAR2, width: 12 },
      { header: 'Cost incl. VAT', value: (r) => r.inc_vat, format: SAR2, width: 14 },
    ],
  };

  return [logistics, stock, ...(trows.length > 1 ? [turns] : []), invoice];
}
