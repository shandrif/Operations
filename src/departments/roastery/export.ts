// Roastery Excel export, in the layouts the team used before (monthly production grid, daily roasted tons,
// stock on hand with days on hand, green bean orders, weekly report).
import { api } from '@/api';
import type { ExportColumn, ExportSheet } from '@/excel';
import { addDays, fmtMonth, isoWeek, todayLocal } from '@/format';
import { STATUS_LABEL, daysOnHand, latestLevels, tons, utilisation, type Order, type Product, type Production, type Stock, type Week } from './types';

interface GridRow { code: string; old: string; name: string; unit: string; total: number; days: Record<string, number> }

const dayColumns = (days: string[], decimals: number): ExportColumn<GridRow>[] =>
  days.map((d) => ({
    header: String(Number(d.slice(8))),
    value: (r) => r.days[d] || null,
    format: decimals ? '#,##0.0' : '#,##0',
    width: 8,
  }));

export async function roasterySheets(month: string): Promise<ExportSheet[]> {
  const [{ products }, prod, stock, { orders }, { weeks }] = await Promise.all([
    api<{ products: Product[] }>('/roastery/products'),
    api<Production>(`/roastery/production?month=${month}`),
    api<Stock>('/roastery/stock'),
    api<{ orders: Order[] }>('/roastery/orders'),
    api<{ weeks: Week[] }>(`/roastery/weeks?today=${todayLocal()}&from=2024-04-22`),
  ]);
  const label = fmtMonth(month);
  const byId = new Map(products.map((p) => [p.id, p]));

  // ---- production grid (quantities) and roasted tons per day
  const qty = new Map<number, Record<string, number>>();
  for (const e of prod.entries) {
    const r = qty.get(e.product_id) ?? {};
    r[e.date] = e.quantity;
    qty.set(e.product_id, r);
  }
  const used = products.filter((p) => p.active || qty.has(p.id));
  const gridRows: GridRow[] = used.map((p) => {
    const days = qty.get(p.id) ?? {};
    return { code: p.code, old: p.old_code ?? '', name: p.name, unit: p.unit, total: kg3(Object.values(days).reduce((a, b) => a + b, 0)), days };
  });
  // Tons to the nearest kg, so sums carry no float noise into Excel.
  const kg3 = (t: number) => Math.round(t * 1000) / 1000;
  const tonRows: GridRow[] = used
    .filter((p) => p.kg_per_unit)
    .map((p) => {
      const days: Record<string, number> = {};
      for (const [d, q] of Object.entries(qty.get(p.id) ?? {})) days[d] = tons(q, p.kg_per_unit);
      return { code: p.code, old: p.old_code ?? '', name: p.name, unit: 't', total: kg3(Object.values(days).reduce((a, b) => a + b, 0)), days };
    });
  const dayTotals: Record<string, number> = {};
  for (const r of tonRows) for (const [d, t] of Object.entries(r.days)) dayTotals[d] = (dayTotals[d] ?? 0) + t;
  for (const d in dayTotals) dayTotals[d] = kg3(dayTotals[d]);
  const offDays = new Set(prod.day_info.filter((d) => d.day_off).map((d) => d.date));
  const totalRow: GridRow = {
    code: '',
    old: '',
    name: `Roasted, tons${offDays.size ? ` (days off: ${[...offDays].map((d) => Number(d.slice(8))).join(', ')})` : ''}`,
    unit: 't',
    total: kg3(Object.values(dayTotals).reduce((a, b) => a + b, 0)),
    days: dayTotals,
  };

  const gridColumns = (decimals: number): ExportColumn<GridRow>[] => [
    { header: 'Code', value: (r) => r.code, width: 14 },
    { header: 'Old code', value: (r) => r.old, width: 12 },
    { header: 'Item', value: (r) => r.name, width: 46 },
    { header: 'Unit', value: (r) => r.unit, width: 7 },
    { header: 'Total', value: (r) => r.total || null, format: decimals ? '#,##0.0' : '#,##0', width: 12 },
    ...dayColumns(prod.days, decimals),
  ];

  // ---- stock on hand
  const latest = latestLevels(stock.levels);
  interface StockRow { kind: string; group: string; item: string; qty: number | null; unit: string; target: number | null; doh: number | null; date: string; note: string }
  const stockRows: StockRow[] = [];
  for (const g of stock.groups) {
    const items = stock.items.filter((i) => i.group_id === g.id && i.active);
    let sum = 0;
    for (const i of items) {
      const l = latest.get(i.id)?.now;
      sum += l?.quantity ?? 0;
      stockRows.push({
        kind: g.kind === 'green' ? 'Green' : 'Roasted', group: g.name, item: i.name, qty: l?.quantity ?? null, unit: g.unit,
        target: null, doh: l ? daysOnHand(l.quantity, g.monthly_target) : null, date: l?.date ?? '', note: i.note,
      });
    }
    stockRows.push({
      kind: g.kind === 'green' ? 'Green' : 'Roasted', group: g.name, item: `Total ${g.name}`, qty: sum, unit: g.unit,
      target: g.monthly_target, doh: daysOnHand(sum, g.monthly_target), date: '', note: '',
    });
  }

  return [
    { name: `Production ${label}`, rows: [...gridRows, totalRow], columns: gridColumns(0) },
    { name: `Roasted tons ${label}`, rows: [...tonRows, totalRow], columns: gridColumns(1) },
    {
      name: 'Stock on hand',
      rows: stockRows,
      columns: [
        { header: 'Type', value: (r) => r.kind, width: 10 },
        { header: 'Group', value: (r) => r.group, width: 18 },
        { header: 'Item', value: (r) => r.item, width: 36 },
        { header: 'Quantity', value: (r) => r.qty, format: '#,##0', width: 12 },
        { header: 'Unit', value: (r) => r.unit, width: 7 },
        { header: 'Target a month', value: (r) => r.target, format: '#,##0', width: 15 },
        { header: 'Days on hand', value: (r) => (r.doh == null ? null : Math.round(r.doh * 10) / 10), format: '0.0', width: 14 },
        { header: 'Counted on', value: (r) => (r.date ? new Date(`${r.date}T00:00:00`) : null), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Note', value: (r) => r.note, width: 34 },
      ],
    },
    {
      name: 'Green bean orders',
      rows: orders,
      columns: [
        { header: 'Order', value: (o: Order) => o.description, width: 36 },
        { header: 'For', value: (o: Order) => o.group_name ?? '', width: 18 },
        { header: 'Supplier', value: (o: Order) => o.supplier, width: 18 },
        { header: 'Containers', value: (o: Order) => o.containers, format: '#,##0.##', width: 12 },
        { header: 'ETA', value: (o: Order) => (o.eta ? new Date(`${o.eta}T00:00:00`) : null), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Status', value: (o: Order) => STATUS_LABEL[o.status], width: 12 },
        { header: 'Note', value: (o: Order) => o.note, width: 30 },
      ],
    },
    {
      name: 'Weekly report',
      rows: weeks,
      columns: [
        { header: 'Week', value: (w: Week) => `Week ${String(isoWeek(w.week_start)).padStart(2, '0')} ${addDays(w.week_start, 3).slice(0, 4)}`, width: 14 },
        { header: 'From', value: (w: Week) => new Date(`${w.week_start}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Output (t)', value: (w: Week) => Math.round(w.output_tons * 100) / 100 || null, format: '#,##0.00', width: 12 },
        { header: 'Weekly tons', value: (w: Week) => w.weekly_tons ?? null, format: '#,##0.00', width: 12 },
        { header: 'Planned tons', value: (w: Week) => w.planned_tons ?? null, format: '#,##0.00', width: 13 },
        { header: 'Utilisation %', value: (w: Week) => { const u = utilisation(w.weekly_tons, w.planned_tons); return u == null ? null : Math.round(u * 10) / 10; }, format: '0.0', width: 13 },
        { header: 'Rejected batches', value: (w: Week) => w.rejected_batches ?? null, width: 16 },
        { header: 'Note', value: (w: Week) => w.note ?? '', width: 30 },
      ],
    },
  ];
}
