import { describe, expect, it } from 'vitest';
import { countDateOk, latestCounts, orderingStatus, shipmentStats, sumShipments } from './warehouse-calc';

describe('shipmentStats', () => {
  it('works out delayed, OTIF % and emergency % like the weekly sheet', () => {
    expect(shipmentStats({ orders: 40, on_time: 38, emergency: 10 })).toEqual({ delayed: 2, otif: 0.95, emergency_pct: 0.25 });
  });
  it('leaves the percentages empty when there were no orders', () => {
    expect(shipmentStats({ orders: 0, on_time: 0, emergency: 0 })).toEqual({ delayed: 0, otif: null, emergency_pct: null });
  });
  it('adds up rows for daily and weekly totals', () => {
    expect(sumShipments([{ orders: 10, on_time: 9, emergency: 1 }, { orders: 5, on_time: 5, emergency: 0 }])).toEqual({ orders: 15, on_time: 14, emergency: 1 });
  });
});

describe('orderingStatus', () => {
  it('copies the sheet: OK when blank or at or after the target time, otherwise NO', () => {
    expect(orderingStatus(null)).toBe('OK');
    expect(orderingStatus('09:00')).toBe('OK');
    expect(orderingStatus('10:30')).toBe('OK');
    expect(orderingStatus('08:45')).toBe('NO');
  });
});

describe('countDateOk', () => {
  it('accepts today and yesterday only', () => {
    expect(countDateOk('2026-12-16', '2026-12-16')).toBe(true);
    expect(countDateOk('2026-12-15', '2026-12-16')).toBe(true);
    expect(countDateOk('2026-12-14', '2026-12-16')).toBe(false);
    expect(countDateOk('2026-12-17', '2026-12-16')).toBe(false);
  });
});

describe('latestCounts', () => {
  it('keeps the latest count per mug and warehouse, and the last count date per warehouse', () => {
    const r = latestCounts([
      { mug_id: 1, warehouse_id: 1, date: '2026-12-14', quantity: 10 },
      { mug_id: 1, warehouse_id: 1, date: '2026-12-15', quantity: 8 },
      { mug_id: 2, warehouse_id: 2, date: '2026-12-13', quantity: 5 },
    ]);
    expect(r.cell.get('1:1')).toEqual({ quantity: 8, date: '2026-12-15', before: 10 });
    expect(r.cell.get('2:2')).toEqual({ quantity: 5, date: '2026-12-13', before: null });
    expect(r.warehouseDate.get(1)).toBe('2026-12-15');
    expect(r.warehouseDate.get(2)).toBe('2026-12-13');
  });
});
