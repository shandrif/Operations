import { describe, expect, it } from 'vitest';
import { packDaysOnHand, restDays } from './packaging';

describe('restDays', () => {
  it('is the days between roasting and packing', () => {
    expect(restDays('2026-11-20', '2026-12-05')).toBe(15);
    expect(restDays('2026-12-01', '2026-12-05')).toBe(4);
    expect(restDays('2026-02-27', '2026-03-02')).toBe(3);
  });
});

describe('packDaysOnHand', () => {
  it('divides the stock by the average daily consumption', () => {
    expect(packDaysOnHand(9000, 600)).toBe(15);
    expect(packDaysOnHand(0, 600)).toBe(0);
  });
  it('has no figure without a stock report or a consumption above zero', () => {
    expect(packDaysOnHand(null, 600)).toBeNull();
    expect(packDaysOnHand(9000, null)).toBeNull();
    expect(packDaysOnHand(9000, 0)).toBeNull();
    expect(packDaysOnHand(9000, -5)).toBeNull();
  });
});
