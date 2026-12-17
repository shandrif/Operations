import { describe, expect, it } from 'vitest';
import { gasHistory } from './gas';

describe('gasHistory', () => {
  it('gives the change since the previous reading in the same unit, newest first', () => {
    const rows = [
      { id: 1, date: '2026-12-01', amount: 80, unit: '%' },
      { id: 2, date: '2026-12-05', amount: 55, unit: '%' },
      { id: 3, date: '2026-12-06', amount: 95, unit: '%' },
      { id: 4, date: '2026-12-07', amount: 400, unit: 'kg' },
    ];
    expect(gasHistory(rows).map((r) => [r.id, r.change])).toEqual([
      [4, null],
      [3, 40],
      [2, -25],
      [1, null],
    ]);
  });
  it('orders readings on the same day by when they were entered', () => {
    const rows = [
      { id: 7, date: '2026-12-02', amount: 50, unit: 'kg' },
      { id: 6, date: '2026-12-02', amount: 60, unit: 'kg' },
    ];
    expect(gasHistory(rows).map((r) => [r.id, r.change])).toEqual([
      [7, -10],
      [6, null],
    ]);
  });
});

it('a change that rounds to zero is 0, not -0', () => {
  const [last] = gasHistory([{ id: 1, date: '2026-12-01', amount: 10.0004, unit: 'kg' }, { id: 2, date: '2026-12-02', amount: 10.0001, unit: 'kg' }]);
  expect(Object.is(last.change, 0)).toBe(true);
});
