// Export of the 'Warehouse Daily IN & OUT' sheet (the chosen month, with its productivity tables) and the
// 'Warehouse Capacity & Utilization' sheet (every week starting in the chosen month), plus the warehouse master.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { fmtDay, weekLabel } from '@/format';
import {
  DAYS_PER_MONTH, DEFAULT_STAFFING, byRegion, capacityLines, capacityRow, capacityTotals, flowTotals, monthly, net, productivity,
  type CapacityData, type FlowWarehouse, type InOutData,
} from './types';

const N = '#,##0';
const N2 = '#,##0.00';
const P = '0%';
const P1 = '0.0%';

export async function sheets(month: string): Promise<ExportSheet[]> {
  const [d, w, first] = await Promise.all([
    api<InOutData>(`/warehouse/flow/inout?month=${month}`),
    api<{ warehouses: FlowWarehouse[] }>('/warehouse/flow/warehouses'),
    api<CapacityData>('/warehouse/flow/capacity'),
  ]);
  const weeks = first.weeks.filter((wk) => wk.startsWith(month));
  const capWeeks = await Promise.all(weeks.map((wk) => api<CapacityData>(`/warehouse/flow/capacity?week=${wk}`)));

  // ---- Daily IN & OUT: one row per warehouse, then TOTAL (Daily Avg) and TOTAL (Monthly Avg)
  type FRow = {
    region: string; name: string; branches: number | null; deliveries: number | null; out_c: number | null; in_c: number | null; pct_c: number | null;
    net_c: number | null; out_p: number | null; in_p: number | null; pct_p: number | null; net_p: number | null; note: string;
  };
  const byId = new Map(d.rows.map((r) => [r.warehouse_id, r]));
  const frows: FRow[] = byRegion(d.warehouses).map((wh) => {
    const r = byId.get(wh.id);
    return {
      region: wh.region, name: wh.name, branches: r?.served_branches ?? null, deliveries: r?.daily_deliveries ?? null,
      out_c: r?.out_cartons ?? null, in_c: r?.in_cartons ?? null, pct_c: r?.cartons_pct ?? null, net_c: net(r?.in_cartons ?? null, r?.out_cartons ?? null),
      out_p: r?.out_pallets ?? null, in_p: r?.in_pallets ?? null, pct_p: r?.pallets_pct ?? null, net_p: net(r?.in_pallets ?? null, r?.out_pallets ?? null),
      note: r?.note ?? '',
    };
  });
  const t = flowTotals(d.rows);
  const m = monthly(t);
  const own = d.staffing?.month === month ? d.staffing : null;
  frows.push(
    { region: 'TOTAL (Daily Avg)', name: '', branches: t.served_branches, deliveries: t.daily_deliveries, out_c: t.out_cartons, in_c: t.in_cartons, pct_c: own?.cartons_pct_total ?? null, net_c: t.net_cartons, out_p: t.out_pallets, in_p: t.in_pallets, pct_p: own?.pallets_pct_total ?? null, net_p: t.net_pallets, note: '' },
    { region: `TOTAL (Monthly Avg, x${DAYS_PER_MONTH})`, name: '', branches: null, deliveries: null, out_c: m.out_cartons, in_c: m.in_cartons, pct_c: null, net_c: m.net_cartons, out_p: m.out_pallets, in_p: m.in_pallets, pct_p: null, net_p: m.net_pallets, note: '' },
  );
  const flow: ExportSheet<FRow> = {
    name: 'Daily IN & OUT',
    rows: frows,
    columns: [
      { header: 'Region', value: (r) => r.region, width: 22 },
      { header: 'Warehouse', value: (r) => r.name, width: 26 },
      { header: 'Served Branches', value: (r) => r.branches, format: N, width: 10 },
      { header: 'Daily Delivery', value: (r) => r.deliveries, format: N, width: 10 },
      { header: 'OUT Cartons', value: (r) => r.out_c, format: N, width: 11 },
      { header: 'IN Cartons', value: (r) => r.in_c, format: N, width: 11 },
      { header: 'Cartons %', value: (r) => r.pct_c, format: P, width: 10 },
      { header: 'Net Cartons', value: (r) => r.net_c, format: N, width: 11 },
      { header: 'OUT Pallets', value: (r) => r.out_p, format: N, width: 11 },
      { header: 'IN Pallets', value: (r) => r.in_p, format: N, width: 11 },
      { header: 'Pallets %', value: (r) => r.pct_p, format: P, width: 10 },
      { header: 'Net Pallets', value: (r) => r.net_p, format: N, width: 11 },
      { header: 'Note', value: (r) => r.note, width: 30 },
    ],
  };

  // ---- Productivity: the sheet's three tables and the performance block, one row each
  const s = d.staffing ?? { ...DEFAULT_STAFFING };
  const p = productivity(t, s);
  type PRow = { table: string; scope: string; people?: number | null; in?: number | null; out?: number | null; total?: number | null; hours?: number | null; totalHours?: number | null; cph: number | null; target?: number | null; pct?: number | null };
  const prows: PRow[] = [
    { table: 'Scope', scope: 'Only Picking', cph: p.pickingOnly },
    { table: 'Scope', scope: 'Warehouse Workers (Receiving + Picking + Putaway)', cph: p.warehouseWorkers },
    { table: 'Scope', scope: 'Total Network', cph: p.totalNetwork },
    ...([['Warehouse Workers (Receiving + Picking + Putaway)', p.daily.workers], ['Delivery Helpers (With Drivers)', p.daily.helpers], ['Total Network', p.daily.network]] as const).map(
      ([scope, l]): PRow => ({ table: 'Warehouse & Delivery (Daily)', scope, people: l.people, in: l.in, out: l.out, total: l.total, hours: s.shift_hours, totalHours: l.hours, cph: l.cph }),
    ),
    ...([['IN (Receiving)', p.final.receiving], ['OUT (Picking)', p.final.picking], ['Total Daily', p.final.total]] as const).map(
      ([scope, l]): PRow => ({ table: 'Warehouse Only', scope, people: l.workers, total: l.cartons, hours: l.hours, totalHours: l.totalHours, cph: l.cph }),
    ),
    ...([['Only Picking Cartons / Hour', p.performance.picking], ['WH Workers Receiving + Putaway (Cartons / Hour)', p.performance.warehouse], ['Average', p.performance.average]] as const).map(
      ([scope, l]): PRow => ({ table: 'Productivity Performance', scope, cph: l.actual, target: l.target, pct: l.pct }),
    ),
  ];
  const prod: ExportSheet<PRow> = {
    name: 'IN & OUT productivity',
    rows: prows,
    columns: [
      { header: 'Table', value: (r) => r.table, width: 26 },
      { header: 'Scope', value: (r) => r.scope, width: 46 },
      { header: 'Workers', value: (r) => r.people, format: N, width: 9 },
      { header: 'IN Cartons', value: (r) => r.in, format: N, width: 11 },
      { header: 'OUT Cartons', value: (r) => r.out, format: N, width: 11 },
      { header: 'Total Cartons', value: (r) => r.total, format: N, width: 12 },
      { header: 'Hours', value: (r) => r.hours, format: '0.0', width: 8 },
      { header: 'Total Hours', value: (r) => r.totalHours, format: N, width: 10 },
      { header: 'Cartons / Hour', value: (r) => r.cph, format: N2, width: 12 },
      { header: 'Target', value: (r) => r.target, format: N, width: 8 },
      { header: '%', value: (r) => r.pct, format: P1, width: 8 },
    ],
  };

  // ---- Capacity & Utilization: each week starting in the month, then its Overall Total
  type CRow = { week: string; region: string; name: string; area: number | null; capacity: number | null; stock: number | null; util: number | null; spare: number | null };
  const crows: CRow[] = capWeeks.flatMap((c) => {
    const label = `${weekLabel(c.week, true)} (${fmtDay(c.week)})`;
    const order = new Map(byRegion(c.warehouses).map((x, i) => [x.id, i]));
    const lines = capacityLines(c).sort((a, b) => order.get(a.warehouse.id)! - order.get(b.warehouse.id)!);
    const tot = capacityTotals(lines);
    return [
      ...lines.map((l) => ({ week: label, region: l.warehouse.region, name: l.warehouse.name, area: l.area_m2, capacity: l.capacity_pallets, stock: l.stock_pallets, ...mapRow(l.stock_pallets, l.capacity_pallets) })),
      { week: label, region: 'Overall Total', name: '', area: tot.area_m2, capacity: tot.capacity_pallets, stock: tot.stock_pallets, util: tot.utilisation, spare: tot.spare },
    ];
  });
  const capacity: ExportSheet<CRow> = {
    name: 'Capacity & Utilization',
    rows: crows,
    columns: [
      { header: 'Week', value: (r) => r.week, width: 22 },
      { header: 'Region', value: (r) => r.region, width: 16 },
      { header: 'Warehouse', value: (r) => r.name, width: 26 },
      { header: 'Area (m²)', value: (r) => r.area, format: N, width: 10 },
      { header: 'Capacity (Pallets)', value: (r) => r.capacity, format: N, width: 12 },
      { header: 'Actual Stock (Pallets)', value: (r) => r.stock, format: N, width: 12 },
      { header: 'Utilization %', value: (r) => r.util, format: '0.00%', width: 12 },
      { header: 'Spare Pallets (capacity − stock)', value: (r) => r.spare, format: N, width: 14 },
    ],
  };

  // ---- Warehouse master (reference)
  const master: ExportSheet<FlowWarehouse> = {
    name: 'Warehouse capacity master',
    rows: byRegion(w.warehouses).filter((x) => x.in_capacity || x.in_flow),
    columns: [
      { header: 'Region', value: (r) => r.region, width: 14 },
      { header: 'Warehouse', value: (r) => r.name, width: 26 },
      { header: 'Area (m²)', value: (r) => r.area_m2, format: N, width: 10 },
      { header: 'Capacity (Pallets)', value: (r) => r.capacity_pallets, format: N, width: 12 },
      { header: 'On capacity report', value: (r) => (r.in_capacity ? 'Yes' : 'No'), width: 12 },
      { header: 'On IN & OUT report', value: (r) => (r.in_flow ? 'Yes' : 'No'), width: 12 },
    ],
  };
  return [flow, prod, capacity, master];
}

const mapRow = (stock: number | null, capacity: number | null) => {
  const r = capacityRow(stock, capacity);
  return { util: r.utilisation, spare: r.spare };
};
