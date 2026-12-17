import { describe, expect, it } from 'vitest';
import { MATURING_DAYS, maturingLots, maturingStock, producedAfter, toItemUnit, type MaturingProduct } from './maturing';

const kgBag: MaturingProduct = { id: 1, unit: 'kg', kg_per_unit: 1, stock_item_id: 10 };
const bag250: MaturingProduct = { id: 2, unit: 'pcs', kg_per_unit: 0.25, stock_item_id: 20 };
const ufo: MaturingProduct = { id: 3, unit: 'pcs', kg_per_unit: null, stock_item_id: 30 };
const units = new Map([[10, 'kg'], [20, 'pcs'], [30, 'pcs']]);

describe('toItemUnit', () => {
  it('keeps the quantity when units match, turns pieces into kg by weight, and refuses what cannot convert', () => {
    expect(toItemUnit(100, kgBag, 'kg')).toBe(100);
    expect(toItemUnit(100, bag250, 'pcs')).toBe(100);
    expect(toItemUnit(100, bag250, 'kg')).toBe(25);
    expect(toItemUnit(100, ufo, 'kg')).toBeNull(); // no weight per piece
    expect(toItemUnit(100, kgBag, 'pcs')).toBeNull();
  });
});

describe('maturingLots', () => {
  const today = '2026-12-17';
  const production = [
    { date: '2026-12-03', product_id: 1, quantity: 500 }, // 14 days ago: matured today
    { date: '2026-12-04', product_id: 1, quantity: 400 }, // 13 days ago: 1 day left
    { date: '2026-12-17', product_id: 1, quantity: 300 }, // today: 14 days left
    { date: '2026-12-10', product_id: 2, quantity: 1000 },
    { date: '2026-12-10', product_id: 9, quantity: 50 }, // product not linked
  ];
  const lots = maturingLots([kgBag, bag250, { id: 9, unit: 'kg', kg_per_unit: 1, stock_item_id: null }], production, units, today);

  it('takes roasting from the last 14 days, with the day it is ready and the days left', () => {
    expect(MATURING_DAYS).toBe(14);
    expect(lots).toEqual([
      { item_id: 10, date: '2026-12-04', quantity: 400, ready_on: '2026-12-18', days_left: 1 },
      { item_id: 20, date: '2026-12-10', quantity: 1000, ready_on: '2026-12-24', days_left: 7 },
      { item_id: 10, date: '2026-12-17', quantity: 300, ready_on: '2026-12-31', days_left: 14 },
    ]);
  });
  it('adds products that share a stock item and a day into one lot', () => {
    const two = maturingLots([kgBag, { ...kgBag, id: 4 }], [{ date: '2026-12-15', product_id: 1, quantity: 10 }, { date: '2026-12-15', product_id: 4, quantity: 5 }], units, today);
    expect(two).toEqual([{ item_id: 10, date: '2026-12-15', quantity: 15, ready_on: '2026-12-29', days_left: 12 }]);
  });

  it('splits the counted stock: the part roasted on or before the count that is still maturing is unmatured', () => {
    const itemLots = lots.filter((l) => l.item_id === 10);
    // Counted 2026-12-15: includes the 4 Dec lot (still maturing) but not today's roast.
    // Today's 300 kg was roasted after the count: it is added to the stock and is all still unmatured.
    expect(maturingStock(itemLots, { date: '2026-12-15', quantity: 5000 }, 300)).toEqual({ unmatured: 700, matured: 4600, next: itemLots[0] });
    expect(maturingStock(itemLots, undefined, 0)).toEqual({ unmatured: 700, matured: null, next: itemLots[0] });
    expect(maturingStock([], { date: '2026-12-15', quantity: 80 }, 0)).toEqual({ unmatured: 0, matured: 80, next: null });
  });
  it('roasting after the count moves to matured once its 14 days are up', () => {
    // Counted 1,000 on 1 Dec, 500 roasted 2 Dec. On 16 Dec that lot is ready: 1,500 matured, nothing unmatured.
    const later = maturingLots([kgBag], [{ date: '2026-12-02', product_id: 1, quantity: 500 }], units, '2026-12-16');
    expect(later).toEqual([]);
    expect(maturingStock(later, { date: '2026-12-01', quantity: 1000 }, 500)).toEqual({ unmatured: 0, matured: 1500, next: null });
  });
  it('totals what was roasted after a date, in the stock item unit', () => {
    const rows = [{ date: '2026-12-01', product_id: 2, quantity: 100 }, { date: '2026-12-02', product_id: 2, quantity: 40 }, { date: '2026-12-03', product_id: 1, quantity: 9 }];
    expect(producedAfter([kgBag, bag250], rows, units, 20, '2026-12-01')).toBe(40);
  });
});
