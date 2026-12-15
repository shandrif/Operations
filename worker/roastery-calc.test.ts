import { describe, expect, it } from 'vitest';
import { daysOnHand, isoWeekStart, monthDays, tons, utilisation, weekOutputTons } from './roastery-calc';

describe('tons', () => {
  it('converts 250 g bags to tons', () => expect(tons(29640, 0.25)).toBeCloseTo(7.41));
  it('converts kg to tons', () => expect(tons(35144, 1)).toBeCloseTo(35.144));
  it('returns 0 for products not counted in tons', () => expect(tons(8000, null)).toBe(0));
});

describe('daysOnHand (same formula as the Excel files: qty / monthly target × 30)', () => {
  it('green Ethiopian espresso', () => expect(daysOnHand(19200, 57000)).toBeCloseTo(10.105, 3));
  it('roasted espresso Allana', () => expect(daysOnHand(4604, 45000)).toBeCloseTo(3.069, 3));
  it('is null without a target', () => expect(daysOnHand(3840, 0)).toBeNull());
  it('is null without a target (null)', () => expect(daysOnHand(3840, null)).toBeNull());
});

describe('utilisation', () => {
  it('weekly tons / planned tons × 100', () => expect(utilisation(55.4, 55.8)).toBeCloseTo(99.283, 3));
  it('is null when nothing is planned', () => expect(utilisation(10, 0)).toBeNull());
  it('is null when a figure is missing', () => expect(utilisation(null, 50)).toBeNull());
});

describe('isoWeekStart', () => {
  it('returns the Monday for a Sunday', () => expect(isoWeekStart('2026-12-13')).toBe('2026-12-07'));
  it('returns the same day for a Monday', () => expect(isoWeekStart('2026-12-07')).toBe('2026-12-07'));
  it('crosses a month boundary', () => expect(isoWeekStart('2026-12-01')).toBe('2026-11-30'));
});

describe('weekOutputTons', () => {
  const products = new Map([
    [1, 0.25],
    [2, 1],
    [3, null],
  ]);
  it('sums tons of entries inside the week only', () => {
    const entries = [
      { date: '2026-12-06', product_id: 2, quantity: 1000 }, // previous week
      { date: '2026-12-07', product_id: 1, quantity: 4000 }, // 1 t
      { date: '2026-12-13', product_id: 2, quantity: 2500 }, // 2.5 t
      { date: '2026-12-10', product_id: 3, quantity: 800 }, // not counted
      { date: '2026-12-14', product_id: 2, quantity: 1000 }, // next week
    ];
    expect(weekOutputTons(entries, products, '2026-12-07')).toBeCloseTo(3.5);
  });
});

describe('monthDays', () => {
  it('lists every day of the month', () => {
    const d = monthDays('2026-02');
    expect(d).toHaveLength(28);
    expect(d[0]).toBe('2026-02-01');
    expect(d[27]).toBe('2026-02-28');
  });
  it('rejects a bad month', () => expect(() => monthDays('2026-13')).toThrow());
});
