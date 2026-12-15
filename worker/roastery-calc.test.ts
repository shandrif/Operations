import { describe, expect, it } from 'vitest';
import { daysOnHand, monthDays, tons, utilisation, weekNumber, weekOutputTons, weekStart } from './roastery-calc';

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

describe('weekStart (HM weeks run Sunday to Saturday)', () => {
  it('returns the Sunday for a Tuesday', () => expect(weekStart('2026-12-15')).toBe('2026-12-13'));
  it('returns the same day for a Sunday', () => expect(weekStart('2026-12-13')).toBe('2026-12-13'));
  it('returns the Sunday before for a Saturday', () => expect(weekStart('2026-12-19')).toBe('2026-12-13'));
  it('crosses a month boundary', () => expect(weekStart('2026-12-02')).toBe('2026-11-29'));
  it('crosses a year boundary', () => expect(weekStart('2027-01-01')).toBe('2026-12-27'));
});

describe('weekNumber (week 1 is the week with 1 January, as in Excel WEEKNUM)', () => {
  it('numbers a mid-year week', () => expect(weekNumber('2026-12-13')).toEqual({ year: 2026, week: 51 }));
  it('matches the first week of the old weekly sheet', () => expect(weekNumber('2024-04-21')).toEqual({ year: 2024, week: 17 }));
  it('gives week 1 to the week that holds 1 January', () => expect(weekNumber('2025-12-28')).toEqual({ year: 2026, week: 1 }));
  it('counts a week that starts in December toward the new year', () => expect(weekNumber('2026-12-27')).toEqual({ year: 2027, week: 1 }));
  it('gives the last full week of the year its own number', () => expect(weekNumber('2026-12-20')).toEqual({ year: 2026, week: 52 }));
  it('handles a year that starts on Sunday', () => expect(weekNumber('2023-01-01')).toEqual({ year: 2023, week: 1 }));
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
