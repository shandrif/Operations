import { describe, expect, it } from 'vitest';
import { gasHistory, isLow, latestByTank } from './gas';

describe('gasHistory', () => {
  it("gives the change since the same tank's previous reading, newest first", () => {
    const rows = [
      { id: 1, tank_id: 1, date: '2026-12-01', pct: 80 },
      { id: 2, tank_id: 2, date: '2026-12-01', pct: 60 },
      { id: 3, tank_id: 1, date: '2026-12-05', pct: 55 },
      { id: 4, tank_id: 1, date: '2026-12-06', pct: 95 },
    ];
    expect(gasHistory(rows).map((r) => [r.id, r.change])).toEqual([
      [4, 40],
      [3, -25],
      [2, null],
      [1, null],
    ]);
  });
  it('orders readings on the same day by when they were entered', () => {
    const rows = [
      { id: 7, tank_id: 1, date: '2026-12-02', pct: 50 },
      { id: 6, tank_id: 1, date: '2026-12-02', pct: 60 },
    ];
    expect(gasHistory(rows).map((r) => [r.id, r.change])).toEqual([
      [7, -10],
      [6, null],
    ]);
  });
  it('a change that rounds to zero is 0, not -0', () => {
    const [last] = gasHistory([{ id: 1, tank_id: 1, date: '2026-12-01', pct: 10.0004 }, { id: 2, tank_id: 1, date: '2026-12-02', pct: 10.0001 }]);
    expect(Object.is(last.change, 0)).toBe(true);
  });
});

describe('latestByTank', () => {
  it("gives each tank's newest reading", () => {
    const m = latestByTank([
      { id: 1, tank_id: 1, date: '2026-12-01', pct: 80 },
      { id: 2, tank_id: 1, date: '2026-12-03', pct: 40 },
      { id: 3, tank_id: 2, date: '2026-12-02', pct: 70 },
    ]);
    expect([m.get(1)!.pct, m.get(1)!.change, m.get(2)!.pct, m.has(3)]).toEqual([40, -40, 70, false]);
  });
});

describe('isLow', () => {
  it('is low only below the low level, and never without one', () => {
    expect(isLow(19.5, 20)).toBe(true);
    expect(isLow(20, 20)).toBe(false);
    expect(isLow(5, null)).toBe(false);
  });
});
