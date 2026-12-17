import { describe, expect, it } from 'vitest';
import {
  byRegion, capacityRow, capacityTotals, flowTotals, isSunday, monthly, net, productivity,
  type CapacityInput, type FlowInput, type Staffing,
} from './flow-calc';

// The Nov 2026 rows of 'Warehouse Daily IN & OUT' (E, F, I, J and the typed C, D).
const row = (id: number, out_c: number, in_c: number, out_p: number, in_p: number, branches: number | null = null, deliveries: number | null = null): FlowInput => ({
  warehouse_id: id, served_branches: branches, daily_deliveries: deliveries, out_cartons: out_c, in_cartons: in_c, out_pallets: out_p, in_pallets: in_p,
});
const NOV: FlowInput[] = [
  row(1, 1000, 1650, 45, 62, 51, 18),
  row(2, 850, 1100, 32, 50, null, 4),
  row(3, 50, 75, 4, 6, null, null), // deliveries "as order"
  row(4, 70, 0, 4, 0, null, 7),
  row(5, 900, 1100, 30, 37, 22, 9),
  row(6, 92, 110, 5, 6, null, 2),
  row(7, 75, 100, 4, 5, 10, 2),
  row(8, 110, 120, 6, 6, null, 3),
  row(9, 270, 360, 14, 18, 6, 3),
  row(10, 400, 500, 15, 20, 11, 4),
];
const STAFF: Staffing = { wh_workers: 18, helpers: 12, shift_hours: 8, receiving_hours: 4, picking_hours: 4, target_cph: 60 };

describe('net', () => {
  it('is IN - OUT, like H = F - E and L = J - I', () => {
    expect(net(1650, 1000)).toBe(650);
    expect(net(0, 70)).toBe(-70);
    expect(net(null, 4)).toBe(-4);
  });
  it('is blank when both are blank', () => {
    expect(net(null, null)).toBeNull();
  });
});

describe('flowTotals', () => {
  it('sums the warehouses like row 14 of the sheet', () => {
    const t = flowTotals(NOV);
    expect(t).toMatchObject({ out_cartons: 3817, in_cartons: 5115, net_cartons: 1298, out_pallets: 159, in_pallets: 210, net_pallets: 51 });
    expect(t.served_branches).toBe(100); // C14, typed as 100 in the sheet
    expect(t.daily_deliveries).toBe(52); // the sheet types 50 in D14; the rows add up to 52
  });
  it('is zero for no rows', () => {
    expect(flowTotals([]).out_cartons).toBe(0);
  });
});

describe('monthly', () => {
  it('multiplies the daily totals by 30 like row 15', () => {
    expect(monthly(flowTotals(NOV))).toEqual({ out_cartons: 114510, in_cartons: 153450, net_cartons: 38940, out_pallets: 4770, in_pallets: 6300, net_pallets: 1530 });
  });
});

describe('productivity', () => {
  const p = productivity(flowTotals(NOV), STAFF);
  it('copies the Scope table (B18:B20)', () => {
    expect(p.pickingOnly).toBeCloseTo(106.027778, 5);
    expect(p.warehouseWorkers).toBeCloseTo(62.027778, 5);
    expect(p.totalNetwork).toBeCloseTo(37.216667, 5);
  });
  it('copies the daily productivity table (rows 24-26), including the double-counted total network', () => {
    expect(p.daily.workers).toMatchObject({ people: 18, in: 5115, out: 3817, total: 8932, hours: 144 });
    expect(p.daily.workers.cph).toBeCloseTo(62.027778, 5);
    expect(p.daily.helpers).toMatchObject({ people: 12, in: 0, out: 3817, total: 3817, hours: 96 });
    expect(p.daily.helpers.cph).toBeCloseTo(39.760417, 5);
    expect(p.daily.network).toMatchObject({ people: 30, in: 5115, out: 7634, total: 12749, hours: 240 });
    expect(p.daily.network.cph).toBeCloseTo(53.120833, 5);
  });
  it('copies the final warehouse-only table (rows 31-33), with total hours worked out instead of typed', () => {
    expect(p.final.receiving).toMatchObject({ cartons: 5115, workers: 18, hours: 4, totalHours: 72 });
    expect(p.final.receiving.cph).toBeCloseTo(71.041667, 5);
    expect(p.final.picking.cph).toBeCloseTo(53.013889, 5);
    expect(p.final.total).toMatchObject({ cartons: 8932, hours: 8, totalHours: 144 });
    expect(p.final.total.cph).toBeCloseTo(62.027778, 5);
  });
  it('compares the live picking and warehouse figures with the target, instead of the typed actuals', () => {
    expect(p.performance.picking.actual).toBeCloseTo(106.027778, 5);
    expect(p.performance.picking.pct).toBeCloseTo(1.767130, 5);
    expect(p.performance.warehouse.pct).toBeCloseTo(1.033796, 5);
    expect(p.performance.average.actual).toBeCloseTo(84.027778, 5);
    expect(p.performance.average.pct).toBeCloseTo(1.400463, 5);
  });
  it('is blank rather than dividing by zero', () => {
    const z = productivity(flowTotals(NOV), { ...STAFF, wh_workers: 0, helpers: 0, target_cph: 0 });
    expect(z.pickingOnly).toBeNull();
    expect(z.totalNetwork).toBeNull();
    expect(z.daily.helpers.cph).toBeNull();
    expect(z.performance.picking.pct).toBeNull();
  });
});

// The Week 3 Nov 2026 rows of 'Warehouse Capacity & Utilization' (C, D, E).
const cap = (area: number, capacity: number, stock: number | null): CapacityInput => ({ area_m2: area, capacity_pallets: capacity, stock_pallets: stock });
const WEEK: CapacityInput[] = [
  cap(1400, 1200, 1200), cap(1150, 1000, 1000), cap(600, 310, 295), cap(600, 310, 150), cap(3000, 1700, 1600),
  cap(180, 100, 92), cap(2600, 2050, 1950), cap(180, 100, 85), cap(120, 80, 70), cap(330, 180, 170), cap(540, 310, 290),
];

describe('capacityRow', () => {
  it('is utilisation = stock / capacity (F = E / D)', () => {
    expect(capacityRow(295, 310).utilisation).toBeCloseTo(0.951613, 5);
  });
  it('shows the gap one way for every warehouse: spare pallets = capacity - stock, negative when over', () => {
    expect(capacityRow(150, 310).spare).toBe(160);
    expect(capacityRow(92, 100).spare).toBe(8); // Madinah, which the sheet already did this way
    expect(capacityRow(320, 310).spare).toBe(-10);
  });
  it('is blank without a stock or a capacity', () => {
    expect(capacityRow(null, 310)).toEqual({ utilisation: null, spare: null });
    expect(capacityRow(10, 0).utilisation).toBeNull();
    expect(capacityRow(10, null)).toEqual({ utilisation: null, spare: null });
  });
});

describe('capacityTotals', () => {
  it('copies the Overall Total row, with the spare pallets added up the same way for every warehouse', () => {
    const t = capacityTotals(WEEK);
    expect(t).toMatchObject({ area_m2: 10700, capacity_pallets: 7340, stock_pallets: 6902, spare: 438, counted: 11 });
    expect(t.utilisation).toBeCloseTo(0.940327, 5);
  });
  it('only counts warehouses that have a stock for the week', () => {
    const t = capacityTotals([cap(100, 50, 25), cap(200, 100, null)]);
    expect(t).toMatchObject({ area_m2: 100, capacity_pallets: 50, stock_pallets: 25, utilisation: 0.5, spare: 25, counted: 1 });
  });
  it('is blank when nothing is entered', () => {
    expect(capacityTotals([cap(1, 1, null)]).utilisation).toBeNull();
  });
});

describe('byRegion', () => {
  it('orders warehouses by the sheet regions, then their own order', () => {
    const w = [
      { id: 1, region: 'Southern', sort_order: 1 }, { id: 2, region: 'Central', sort_order: 5 },
      { id: 3, region: 'Central', sort_order: 2 }, { id: 4, region: 'Western', sort_order: 1 }, { id: 5, region: 'Other', sort_order: 0 },
    ];
    expect(byRegion(w).map((x) => x.id)).toEqual([3, 2, 4, 1, 5]);
  });
});

describe('isSunday', () => {
  it('accepts only the Sunday that keys an HM week', () => {
    expect(isSunday('2026-11-15')).toBe(true);
    expect(isSunday('2026-11-16')).toBe(false);
    expect(isSunday('2026-13-01')).toBe(false);
  });
});
