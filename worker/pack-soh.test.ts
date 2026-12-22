import { describe, expect, it } from 'vitest';
import { usableStock, type OnHandRow } from './wh-stock';
import { planPackCounts } from './pack-soh';

const rows: OnHandRow[] = [
  ['Production Main WH', 'PK01030043', 0, 'B2C COFFEE BAG 250G', 'PCS', { SW10121: 159900, SW10123: 500 }],
  ['Production Main WH', 'CN01010042', 0, 'PLASTIC WRAPPING ROLL', 'Roll', { SW10121: 245, SW10122: 5 }],
  ['Main WH', 'CN01010042', 0, 'PLASTIC WRAPPING ROLL', 'Roll', { SW10111: 284 }],
  ['Production Main WH', 'CN01010080', 3, 'Tape for Machine', 'Roll', { 'STAGE-1': 10 }],
];

describe('usableStock', () => {
  it('adds main and receiving, leaves out defective and staged stock', () => {
    const s = usableStock(rows, {});
    expect(s.get('PK01030043')).toBe(159900);
    expect(s.get('CN01010042')).toBe(245 + 5 + 284);
    expect(s.get('CN01010080')).toBe(3);
  });
  it('counts one warehouse only when asked', () => {
    expect(usableStock(rows, {}, 'Production Main WH').get('CN01010042')).toBe(250);
  });
  it("follows the warehouse team's subinventory overrides", () => {
    expect(usableStock(rows, { SW10123: 'main' }).get('PK01030043')).toBe(160400);
  });
});

describe('planPackCounts', () => {
  const stock = new Map([['PK01030043', 159900], ['CN01010042', 250]]);
  const m = (id: number, oracle_item: string, last_date: string | null, last_qty: number | null) => ({ id, name: `M${id}`, oracle_item, last_date, last_qty });

  it('writes the report figure, and 0 for an item the report does not hold', () => {
    expect(planPackCounts('2026-12-20', stock, [m(1, 'PK01030043', null, null), m(2, 'PK01020098', null, null)])).toEqual([
      { id: 1, name: 'M1', oracle_item: 'PK01030043', quantity: 159900 },
      { id: 2, name: 'M2', oracle_item: 'PK01020098', quantity: 0 },
    ]);
  });
  it('keeps a count the roastery took after the report, and skips figures that did not change', () => {
    expect(planPackCounts('2026-12-20', stock, [m(1, 'PK01030043', '2026-12-21', 150000), m(2, 'CN01010042', '2026-12-20', 250)])).toEqual([]);
  });
  it('replaces an older count, or a same-day one that differs', () => {
    expect(planPackCounts('2026-12-20', stock, [m(1, 'PK01030043', '2026-12-18', 1), m(2, 'CN01010042', '2026-12-20', 240)]).map((x) => x.id)).toEqual([1, 2]);
  });
});
