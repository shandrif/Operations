// Roasted coffee rests 14 days before it goes to the stores. Roasting comes from the Production tab:
// each product is linked to the roasted stock item it fills, and a day's output stays unmatured for 14 days.
// Pure functions shared by the API, the screens and the Excel export.
import { addDays } from './roastery-calc';

export const MATURING_DAYS = 14;

export interface MaturingProduct { id: number; unit: string; kg_per_unit: number | null; stock_item_id: number | null }
export interface ProductionRow { date: string; product_id: number; quantity: number }
export interface Lot { item_id: number; date: string; quantity: number; ready_on: string; days_left: number }

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** A product quantity in the stock item's unit, or null when it cannot be converted. */
export function toItemUnit(qty: number, p: Pick<MaturingProduct, 'unit' | 'kg_per_unit'>, itemUnit: string): number | null {
  if (p.unit === itemUnit) return qty;
  if (itemUnit === 'kg' && p.kg_per_unit) return qty * p.kg_per_unit;
  return null;
}

/** Roasting still maturing on `today`, one lot per stock item and roast day, soonest ready first. */
export function maturingLots(products: MaturingProduct[], production: ProductionRow[], itemUnits: Map<number, string>, today: string): Lot[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const lots = new Map<string, Lot>();
  for (const r of production) {
    const p = byId.get(r.product_id);
    const unit = p?.stock_item_id != null ? itemUnits.get(p.stock_item_id) : undefined;
    const age = dayNo(today) - dayNo(r.date);
    if (!p || unit === undefined || age < 0 || age >= MATURING_DAYS) continue;
    const qty = toItemUnit(r.quantity, p, unit);
    if (qty == null) continue;
    const key = `${p.stock_item_id}|${r.date}`;
    const lot = lots.get(key) ?? { item_id: p.stock_item_id!, date: r.date, quantity: 0, ready_on: addDays(r.date, MATURING_DAYS), days_left: MATURING_DAYS - age };
    lot.quantity += qty;
    lots.set(key, lot);
  }
  return [...lots.values()].sort((a, b) => a.date.localeCompare(b.date) || a.item_id - b.item_id);
}

/**
 * One stock item's split. Unmatured is everything still maturing. The last count is taken to include the roasting
 * done up to its date, so matured = count minus the part of it that is still maturing today.
 */
export function maturingStock(lots: Lot[], count: { date: string; quantity: number } | undefined) {
  const unmatured = lots.reduce((s, l) => s + l.quantity, 0);
  const inCount = count ? lots.filter((l) => l.date <= count.date).reduce((s, l) => s + l.quantity, 0) : 0;
  return { unmatured, matured: count ? count.quantity - inCount : null, next: lots[0] ?? null };
}
