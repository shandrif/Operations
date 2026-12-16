import { latestCounts, type MugCount } from '../../../worker/warehouse-calc';

export { orderingStatus, shipmentStats, sumShipments, ORDER_TARGET } from '../../../worker/warehouse-calc';

export interface Warehouse { id: number; name: string; region: string; counts_mugs: number; ships: number; sort_order: number }
export type Category = 'hot' | 'cold' | 'stanley';
export interface Mug { id: number; category: Category; name: string; active: number; sort_order: number }
export interface Count extends MugCount { counted_by: string }
export interface MugData { warehouses: Warehouse[]; mugs: Mug[]; counts: Count[] }
export interface Shipment { warehouse_id: number; date: string; orders: number; on_time: number; emergency: number; reason: string; entered_by: string }
export interface Ordering { date: string; order_time: string | null; remarks: string }

export const CATEGORIES: { key: Category; label: string; totalLabel: string }[] = [
  { key: 'hot', label: 'Hot mugs', totalLabel: 'Total hot' },
  { key: 'cold', label: 'Cold mugs', totalLabel: 'Total cold' },
  { key: 'stanley', label: 'Stanley mugs', totalLabel: 'Total Stanley' },
];

export interface GridRow { mug: Mug; qty: Record<number, number>; before: Record<number, number | null>; total: number }

/**
 * The Mug SOH layout: mugs by group down the side, the mug warehouses across, with each warehouse's
 * latest count. Group and grand totals add up every warehouse (the old sheet left two out).
 */
export function mugGrid(d: MugData, withRemoved = false) {
  const { cell, warehouseDate } = latestCounts(d.counts);
  const warehouses = d.warehouses.filter((w) => w.counts_mugs);
  const groups = CATEGORIES.map((c) => {
    const rows: GridRow[] = d.mugs
      .filter((m) => m.category === c.key && (m.active || withRemoved))
      .map((mug) => {
        const qty: Record<number, number> = {};
        const before: Record<number, number | null> = {};
        for (const w of warehouses) {
          const x = cell.get(`${mug.id}:${w.id}`);
          qty[w.id] = x?.quantity ?? 0;
          before[w.id] = x?.before ?? null;
        }
        return { mug, qty, before, total: Object.values(qty).reduce((a, b) => a + b, 0) };
      });
    const sum = (w: number) => rows.filter((r) => r.mug.active).reduce((s, r) => s + r.qty[w], 0);
    const totals: Record<number, number> = Object.fromEntries(warehouses.map((w) => [w.id, sum(w.id)]));
    return { ...c, rows, totals, total: Object.values(totals).reduce((a, b) => a + b, 0) };
  });
  const grand: Record<number, number> = Object.fromEntries(warehouses.map((w) => [w.id, groups.reduce((s, g) => s + g.totals[w.id], 0)]));
  return {
    warehouses: warehouses.map((w) => ({ ...w, last: warehouseDate.get(w.id) ?? null })),
    groups,
    grand,
    grandTotal: Object.values(grand).reduce((a, b) => a + b, 0),
  };
}
