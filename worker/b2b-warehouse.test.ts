import { describe, expect, it } from 'vitest';
import type { OnHandRow } from './wh-stock';
import { b2bSold, type SalesLine } from './b2b-warehouse';

const products = [
  { id: 4, code: 'WP01010011', old_code: '1623005', name: 'Roasted Coffee Beans (Ethiopian) B2C 250 GM', b2b: 1 },
  { id: 26, code: 'WP01020042', old_code: null, name: 'Roasted Coffee Beans (Uganda Mananasi) B2C 250 GM', b2b: 1 },
  { id: 9, code: 'WP01010004', old_code: null, name: 'Roasted Coffee Ethiopian 1KG (Drip)', b2b: 0 },
];
const onHand: OnHandRow[] = [['Main WH', 'WP01020042', 0, 'Roasted Coffee Beans (Mananasi) B2C 250 GM', 'PCS', { SW10111: 5 }]];
const s = (name: string, qty: number): SalesLine => ['2026-12-03', 'A customer', name, qty];

describe('b2bSold', () => {
  it('adds up what was sold and takes returns off', () => {
    const r = b2bSold(products, onHand, [s('Roasted Coffee Beans (Ethiopian) B2C 250 GM', 34542), s('roasted  coffee beans (ethiopian) B2C 250 GM ', -7444)]);
    expect(r.sold[4]).toBe(27098);
  });
  it("finds an item by the Warehouse's name for it, or by a code written in front of the name", () => {
    const r = b2bSold(products, onHand, [
      s('Roasted Coffee Beans (Mananasi) B2C 250 GM', 1308),
      s('WP01010011 - Ethiopian beans', 10),
      s('[1623005] Ethiopian beans', 5),
      s('1623005] Ethiopian beans', 1),
    ]);
    expect(r.sold).toEqual({ 4: 16, 26: 1308 });
    expect(r.unmatched).toEqual([]);
  });
  it('gives 0 to a B2B item without sales, and leaves other items out', () => {
    expect(b2bSold(products, onHand, [s('Roasted Coffee Ethiopian 1KG (Drip)', 350)])).toEqual({ sold: { 4: 0, 26: 0 }, unmatched: [] });
  });
  it('names the coffee it could not match, not other goods or lines without quantity', () => {
    const r = b2bSold(products, onHand, [s('Roasted Uganda Beans 250G', 100), s('Roasted Uganda Beans 250G', 20), s('Croissant Plain', 120), s('Old Coffee Blend', 0), s('Reverse INV 59004', 0)]);
    expect(r.unmatched).toEqual([{ name: 'Roasted Uganda Beans 250G', quantity: 120 }]);
  });
});
