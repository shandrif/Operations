import { describe, expect, it } from 'vitest';
import { planWarehouseCounts, usableStock, type OnHandRow } from './bean-soh';

// Rows as the Warehouse department saves Oracle's On Hand report: [warehouse, item, qty without subinventory, name, uom, {subinventory: qty}]
const rows: OnHandRow[] = [
  ['Production Main WH', 'RM01010008', 0, 'Green Beans (Ethiopian) For Espresso', 'Kilogram', { SW10121: 19080 }],
  ['Main WH', 'WP01010009', 0, 'Roasted Coffee Beans (Colombian) B2C 250 GM', 'PCS', { STAGE: 1692, SW10111: 12675, SW10113: 16 }],
  ['Jeddah WH', 'WP01010009', 0, 'Roasted Coffee Beans (Colombian) B2C 250 GM', 'PCS', { SW20111: 3285, SW20112: 10, SW20113: 6 }],
  ['Tabuk WH', 'WP01010009', 0, 'Roasted Coffee Beans (Colombian) B2C 250 GM', 'PCS', { SW40111: 8, SW40113: 216 }],
  ['Main WH', 'RM01010009', 40, 'Green Beans (Uganda)', 'Kilogram', null],
  ['Main WH', 'RM01010099', 0, 'Odd subinventories', 'Kilogram', { SW99992: 5, SW99999: 7 }],
];

describe('usableStock', () => {
  it('counts main and receiving stock across warehouses, as the Warehouse screens do', () => {
    const s = usableStock(rows, {});
    expect(s.get('RM01010008')).toBe(19080);
    // STAGE (picked for shipping) and defective (…13, and SW40111 at Tabuk) are left out; receiving (…12) counts.
    expect(s.get('WP01010009')).toBe(12675 + 3285 + 10 + 216);
    expect(s.get('RM01010009')).toBe(40); // no subinventory: main
    expect(s.get('RM01010099')).toBe(5); // unlisted code ending in 2 is receiving; others are not usable
  });

  it("follows the warehouse team's subinventory overrides", () => {
    const s = usableStock(rows, { SW10111: 'slow', SW99999: 'main' });
    expect(s.get('WP01010009')).toBe(3285 + 10 + 216);
    expect(s.get('RM01010099')).toBe(12);
  });
});

describe('planWarehouseCounts', () => {
  const stock = new Map([['RM01010008', 19080], ['RM01010009', 40]]);
  it('writes the warehouse figure for linked lots on the report date', () => {
    const plan = planWarehouseCounts('2026-12-20', stock, [
      { id: 1, name: 'Ethiopian Espresso', oracle_item: 'RM01010008', last_date: '2026-12-15', last_qty: 19200 },
      { id: 15, name: 'Uganda', oracle_item: 'RM01010009', last_date: null, last_qty: null },
    ]);
    expect(plan).toEqual([
      { id: 1, name: 'Ethiopian Espresso', oracle_item: 'RM01010008', quantity: 19080 },
      { id: 15, name: 'Uganda', oracle_item: 'RM01010009', quantity: 40 },
    ]);
  });

  it('keeps a newer roastery count, skips unchanged figures, and reads a missing code as none in stock', () => {
    const plan = planWarehouseCounts('2026-12-20', stock, [
      { id: 1, name: 'A', oracle_item: 'RM01010008', last_date: '2026-12-21', last_qty: 5 },
      { id: 2, name: 'B', oracle_item: 'RM01010009', last_date: '2026-12-20', last_qty: 40 },
      { id: 3, name: 'C', oracle_item: 'RM01019999', last_date: '2026-12-01', last_qty: 300 },
    ]);
    expect(plan).toEqual([{ id: 3, name: 'C', oracle_item: 'RM01019999', quantity: 0 }]);
  });
});
