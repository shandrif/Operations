// Warehouse formulas, kept the same as the team's Excel sheets. Shared by the API and the screens.
import { addDays } from './roastery-calc';

export interface ShipmentCounts { orders: number; on_time: number; emergency: number }

/** Delayed = orders − on time; OTIF % = on time ÷ orders; emergency % = emergency ÷ orders. */
export function shipmentStats(s: ShipmentCounts) {
  return {
    delayed: s.orders - s.on_time,
    otif: s.orders ? s.on_time / s.orders : null,
    emergency_pct: s.orders ? s.emergency / s.orders : null,
  };
}

export const sumShipments = (rows: ShipmentCounts[]): ShipmentCounts =>
  rows.reduce((t, r) => ({ orders: t.orders + r.orders, on_time: t.on_time + r.on_time, emergency: t.emergency + r.emergency }), { orders: 0, on_time: 0, emergency: 0 });

export const ORDER_TARGET = '09:00';

/** The On Time Ordering sheet's rule: OK when no time is entered or it is at or after the target, otherwise NO. */
export const orderingStatus = (time: string | null | undefined, target = ORDER_TARGET) => (!time || time >= target ? 'OK' : 'NO');

/** Counts and shipments can be entered for today or yesterday (Riyadh dates). */
export const countDateOk = (date: string, today: string) => date === today || date === addDays(today, -1);

export interface MugCount { mug_id: number; warehouse_id: number; date: string; quantity: number }

/** Latest count per mug and warehouse (with the one before), and each warehouse's last count date. */
export function latestCounts(counts: MugCount[]) {
  const sorted = [...counts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const cell = new Map<string, { quantity: number; date: string; before: number | null }>();
  const warehouseDate = new Map<number, string>();
  for (const c of sorted) {
    const key = `${c.mug_id}:${c.warehouse_id}`;
    const cur = cell.get(key);
    if (!cur) cell.set(key, { quantity: c.quantity, date: c.date, before: null });
    else if (cur.before == null && c.date < cur.date) cur.before = c.quantity;
    if (!warehouseDate.has(c.warehouse_id)) warehouseDate.set(c.warehouse_id, c.date);
  }
  return { cell, warehouseDate };
}
