import { describe, expect, it } from 'vitest';
import { materialStock, materialUse, recipeOn, restDays } from './packaging';

const V = '2000-01-01'; // first version: covers all packing
const recipe = [
  { product_id: 1, material_id: 10, per_unit: 1, from_date: V }, // 250 g bag: one pouch
  { product_id: 1, material_id: 11, per_unit: 1, from_date: V }, // and one label
  { product_id: 1, material_id: 12, per_unit: 1 / 24, from_date: V }, // 24 bags to a carton
  { product_id: 2, material_id: 11, per_unit: 1, from_date: V }, // 1 kg bag: one label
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
  it('can count only packing from a date on', () => {
    expect(materialUse(lines, recipe, '2026-12-02').get(10)).toBe(240);
    expect(materialUse(lines, recipe, '2026-12-05').get(10)).toBe(240); // the count day's packing comes after the count
  });
  it('uses the recipe in force on each packing date, so changing a recipe does not rewrite the past', () => {
    // From 3 Dec product 1 moves to a new pouch (13)
    const changed = [...recipe, { product_id: 1, material_id: 13, per_unit: 1, from_date: '2026-12-03' }, { product_id: 1, material_id: 11, per_unit: 1, from_date: '2026-12-03' }];
    const use = materialUse(lines, changed);
    expect(use.get(10)).toBe(480); // only the 1 Dec packing used the old pouch
    expect(use.get(13)).toBe(240);
    expect(use.get(11)).toBe(820);
    expect(use.get(12)).toBeCloseTo(20); // the new version has no carton
  });
  it('applies the first version to packing before it, so setting up a recipe late still counts earlier packing', () => {
    const late = [{ product_id: 1, material_id: 10, per_unit: 1, from_date: '2026-12-10' }];
    expect(materialUse(lines, late).get(10)).toBe(720);
  });
});

describe('recipeOn', () => {
  it('gives the version in force on a date', () => {
    const r = [
      { product_id: 1, material_id: 10, per_unit: 1, from_date: '2026-12-01' },
      { product_id: 1, material_id: 13, per_unit: 2, from_date: '2026-12-10' },
    ];
    expect(recipeOn(r, 1, '2026-12-09')).toEqual({ from_date: '2026-12-01', rows: [r[0]] });
    expect(recipeOn(r, 1, '2026-12-10')).toEqual({ from_date: '2026-12-10', rows: [r[1]] });
    expect(recipeOn(r, 1, '2026-11-01')).toEqual({ from_date: '2026-12-01', rows: [r[0]] });
    expect(recipeOn(r, 2, '2026-12-10')).toBeNull();
  });
});

describe('materialStock', () => {
  const moves = [
    { material_id: 10, date: '2026-11-30', kind: 'count' as const, quantity: 1000 },
    { material_id: 10, date: '2026-12-01', kind: 'received' as const, quantity: 5000 },
    { material_id: 10, date: '2026-12-04', kind: 'received' as const, quantity: 100 }, // before the count day: in it
    { material_id: 10, date: '2026-12-05', kind: 'count' as const, quantity: 5500 },
    { material_id: 10, date: '2026-12-05', kind: 'received' as const, quantity: 200 }, // count day: comes after the count
    { material_id: 10, date: '2026-12-06', kind: 'received' as const, quantity: 300 },
  ];
  it('is the last count, plus what came in from that day on, minus what packing used from that day on', () => {
    // A count is taken at the start of its day: the 5 Dec delivery and the 5 Dec packing (240) come after it
    expect(materialStock(10, moves, lines, recipe)).toEqual({ stock: 5500 + 500 - 240, counted_on: '2026-12-05', counted: 5500, received: 500, used: 240 });
  });
  it('takes the later of two counts on the same day', () => {
    const two = [...moves, { material_id: 10, date: '2026-12-05', kind: 'count' as const, quantity: 5400 }];
    expect(materialStock(10, two, lines, recipe).counted).toBe(5400);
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
