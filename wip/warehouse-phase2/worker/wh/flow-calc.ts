// The formulas of the 'Warehouse Daily IN & OUT' and 'Warehouse Capacity & Utilization' sheets.
// Shared by the API, the screens and the Excel export. Only inputs are stored; everything here is worked out.
import { weekStart } from '../roastery-calc';

/** Row 15 of the sheet: monthly = daily average x 30, whatever the month's length. */
export const DAYS_PER_MONTH = 30;
/** The order the sheets list regions in. */
export const REGIONS = ['Central', 'Western', 'Northern', 'Eastern', 'Southern'];

const div = (a: number, b: number) => (b ? a / b : null);

export const isSunday = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && weekStart(d) === d;

/** Warehouses in the sheets' region order, then their own order. */
export function byRegion<W extends { region: string; sort_order: number; id: number }>(ws: W[]): W[] {
  const rank = (r: string) => (REGIONS.includes(r) ? REGIONS.indexOf(r) : REGIONS.length);
  return [...ws].sort((a, b) => rank(a.region) - rank(b.region) || a.sort_order - b.sort_order || a.id - b.id);
}

// ---------- Daily IN & OUT ----------

/** One warehouse's month: average daily figures as typed in E, F, I, J (and C, D). */
export interface FlowInput {
  warehouse_id: number;
  served_branches: number | null;
  daily_deliveries: number | null;
  out_cartons: number | null;
  in_cartons: number | null;
  out_pallets: number | null;
  in_pallets: number | null;
}

/** Net = IN - OUT (H = F - E, L = J - I). A blank counts as 0, as in Excel; blank when both are blank. */
export const net = (inn: number | null, out: number | null) => (inn == null && out == null ? null : (inn ?? 0) - (out ?? 0));

const sum = (rows: FlowInput[], k: keyof FlowInput) => rows.reduce((t, r) => t + (r[k] ?? 0), 0);

/** Row 14, TOTAL (Daily Avg). Branches and deliveries are added up (the sheet typed 100 and 50 there). */
export function flowTotals(rows: FlowInput[]) {
  const t = {
    served_branches: sum(rows, 'served_branches'),
    daily_deliveries: sum(rows, 'daily_deliveries'),
    out_cartons: sum(rows, 'out_cartons'),
    in_cartons: sum(rows, 'in_cartons'),
    out_pallets: sum(rows, 'out_pallets'),
    in_pallets: sum(rows, 'in_pallets'),
  };
  return { ...t, net_cartons: t.in_cartons - t.out_cartons, net_pallets: t.in_pallets - t.out_pallets };
}
export type FlowTotals = ReturnType<typeof flowTotals>;

/** Row 15, TOTAL (Monthly Avg): the daily totals x 30. */
export function monthly(t: FlowTotals) {
  const m = (v: number) => v * DAYS_PER_MONTH;
  return {
    out_cartons: m(t.out_cartons), in_cartons: m(t.in_cartons), net_cartons: m(t.net_cartons),
    out_pallets: m(t.out_pallets), in_pallets: m(t.in_pallets), net_pallets: m(t.net_pallets),
  };
}

/** The staffing figures the sheet types: B24 workers, B25 helpers, F24 hours a shift, D31/D32 receiving/picking hours, C39 target. */
export interface Staffing {
  wh_workers: number;
  helpers: number;
  shift_hours: number;
  receiving_hours: number;
  picking_hours: number;
  target_cph: number;
}

const perf = (actual: number | null, target: number) => ({ actual, target, pct: actual == null ? null : div(actual, target) });

/** Every cartons-per-hour figure on the sheet, from the day's totals and the staffing. */
export function productivity(t: { out_cartons: number; in_cartons: number }, s: Staffing) {
  const out = t.out_cartons;
  const inn = t.in_cartons;
  // Scope table B18:B20
  const pickingOnly = div(out, (s.wh_workers / 2) * s.picking_hours);
  const warehouseWorkers = div(out + inn, s.wh_workers * s.shift_hours);
  const totalNetwork = div(out + inn, (s.wh_workers + s.helpers) * s.shift_hours);
  // Daily table rows 24-26. Helpers carry the OUT cartons only (C25 = 0), so the network total counts OUT twice, as the sheet does.
  const line = (people: number, i: number, o: number, hours: number) => ({ people, in: i, out: o, total: i + o, hours, cph: div(i + o, hours) });
  const workers = line(s.wh_workers, inn, out, s.shift_hours * s.wh_workers);
  const helpers = line(s.helpers, 0, out, s.shift_hours * s.helpers);
  const network = line(workers.people + helpers.people, workers.in + helpers.in, workers.out + helpers.out, workers.hours + helpers.hours);
  // Final table rows 31-33 (warehouse workers only). E33 was typed 144; here it is workers x (receiving + picking hours).
  const fin = (cartons: number, hours: number) => ({ cartons, workers: s.wh_workers, hours, totalHours: s.wh_workers * hours, cph: div(cartons, s.wh_workers * hours) });
  // Performance rows 39-41: the sheet typed the actuals (101.86, 60.64); here they are the live B18 and B19.
  const avg = pickingOnly == null || warehouseWorkers == null ? null : (pickingOnly + warehouseWorkers) / 2;
  return {
    pickingOnly,
    warehouseWorkers,
    totalNetwork,
    daily: { workers, helpers, network },
    final: {
      receiving: fin(inn, s.receiving_hours),
      picking: fin(out, s.picking_hours),
      total: fin(inn + out, s.receiving_hours + s.picking_hours),
    },
    performance: {
      picking: perf(pickingOnly, s.target_cph),
      warehouse: perf(warehouseWorkers, s.target_cph),
      average: perf(avg, s.target_cph),
    },
  };
}
export type Productivity = ReturnType<typeof productivity>;

// ---------- Capacity & Utilization ----------

export interface CapacityInput { area_m2: number | null; capacity_pallets: number | null; stock_pallets: number | null }

/** Utilization % = stock / capacity (F = E / D). Spare pallets = capacity - stock for every warehouse; negative means over capacity. */
export function capacityRow(stock: number | null, capacity: number | null) {
  if (stock == null || capacity == null) return { utilisation: null, spare: null };
  return { utilisation: div(stock, capacity), spare: capacity - stock };
}

/** Overall Total row, over the warehouses that have a stock for the week. */
export function capacityTotals(rows: CapacityInput[]) {
  const done = rows.filter((r) => r.stock_pallets != null);
  const add = (k: keyof CapacityInput) => done.reduce((t, r) => t + (r[k] ?? 0), 0);
  const capacity = add('capacity_pallets');
  const stock = add('stock_pallets');
  return {
    area_m2: add('area_m2'),
    capacity_pallets: capacity,
    stock_pallets: stock,
    utilisation: done.length ? div(stock, capacity) : null,
    spare: done.length ? capacity - stock : null,
    counted: done.length,
  };
}
