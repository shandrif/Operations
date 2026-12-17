import { describe, expect, it } from 'vitest';
import { materialStock, materialUse, restDays } from './packaging';

const recipe = [
  { product_id: 1, material_id: 10, per_unit: 1 }, // 250 g bag: one pouch
  { product_id: 1, material_id: 11, per_unit: 1 }, // and one label
  { product_id: 1, material_id: 12, per_unit: 1 / 24 }, // 24 bags to a carton
  { product_id: 2, material_id: 11, per_unit: 1 }, // 1 kg bag: one label
];
const lines = [
  { date: '2026-12-01', product_id: 1, quantity: 480, roast_date: null },
  { date: '2026-12-05', product_id: 1, quantity: 240, roast_date: '2026-11-20' },
  { date: '2026-12-05', product_id: 2, quantity: 100, roast_date: null },
  { date: '2026-12-06', product_id: 3, quantity: 50, roast_date: null }, // no recipe
];

describe('materialUse', () => {
  it('works out packaging used from what was packed and each product recipe', () => {
    const use = materialUse(lines, recipe);
    expect(use.get(10)).toBe(720);
    expect(use.get(11)).toBe(820);
    expect(use.get(12)).toBeCloseTo(30);
    expect(use.has(13)).toBe(false);
  });
  it('can count only packing after a date', () => {
    expect(materialUse(lines, recipe, '2026-12-01').get(10)).toBe(240);
  });
});

describe('materialStock', () => {
  const moves = [
    { material_id: 10, date: '2026-11-30', kind: 'count' as const, quantity: 1000 },
    { material_id: 10, date: '2026-12-01', kind: 'received' as const, quantity: 5000 },
    { material_id: 10, date: '2026-12-04', kind: 'count' as const, quantity: 5500 },
    { material_id: 10, date: '2026-12-04', kind: 'received' as const, quantity: 200 }, // same day as the count: in it
    { material_id: 10, date: '2026-12-06', kind: 'received' as const, quantity: 300 },
  ];
  it('is the last count, plus what came in after it, minus what packing used after it', () => {
    expect(materialStock(10, moves, lines, recipe)).toEqual({ stock: 5500 + 300 - 240, counted_on: '2026-12-04', counted: 5500, received: 300, used: 240 });
  });
  it('with no count, starts from zero: everything received minus everything used', () => {
    expect(materialStock(11, [{ material_id: 11, date: '2026-11-01', kind: 'received', quantity: 2000 }], lines, recipe)).toEqual({ stock: 1180, counted_on: null, counted: null, received: 2000, used: 820 });
  });
});

describe('restDays', () => {
  it('is the days between roasting and packing', () => {
    expect(restDays('2026-11-20', '2026-12-05')).toBe(15);
    expect(restDays('2026-12-01', '2026-12-05')).toBe(4);
  });
});
