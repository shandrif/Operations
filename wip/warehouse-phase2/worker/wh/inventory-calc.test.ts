import { describe, expect, it } from 'vitest';
import {
  abc, abcSummary, category, checkItem, cleanName, countTotals, itemLine, parseCountSheet, qtyColumn, type CountItem,
} from './inventory-calc';

const item = (code: string, avg_cost: number, qty: number[]): CountItem => ({ code, name: code, unit: 'PCS', avg_cost, qty });

describe('cleanName', () => {
  it('trims and collapses spaces', () => {
    expect(cleanName('  Gloves box 1000 pcs ')).toBe('Gloves box 1000 pcs');
    expect(cleanName('WINETR CHERRY MUG  ')).toBe('WINETR CHERRY MUG');
  });
  it('keeps the English part of a name with Arabic after a slash', () => {
    expect(cleanName('Hot Mug – Black / كوب ساخن – أسود')).toBe('Hot Mug – Black');
    expect(cleanName('Roasted Coffee(Brazilian) B2C 250 GM Sig/قهوة محمصة (برازيلية) 250 جرام')).toBe('Roasted Coffee(Brazilian) B2C 250 GM Sig');
    expect(cleanName('Hot Mug – Green (National) Fazaa)/ ( كوب ساخن - أخضر (الفزعة')).toBe('Hot Mug – Green (National) Fazaa)');
  });
  it('leaves slashes without Arabic alone', () => {
    expect(cleanName('ZIP- ZG20A/3 KM')).toBe('ZIP- ZG20A/3 KM');
  });
});

describe('category', () => {
  it('comes from the first two letters of the code', () => {
    expect(category('RM01020002')).toBe('Raw materials');
    expect(category('PK01010008')).toBe('Packaging');
    expect(category('XX01')).toBe('Other');
  });
});

describe('itemLine', () => {
  it('values each location at qty x average cost (F = E x D) and totals the qty (Q = E+G+I+K+M+O)', () => {
    const l = itemLine(item('CN01010001', 0.10314, [158400, 0, 64800, 28800, 33600, 19200]));
    expect(l.total_qty).toBe(304800);
    expect(l.values[0]).toBeCloseTo(16337.376, 6);
    expect(l.value).toBeCloseTo(304800 * 0.10314, 6);
  });
});

describe('countTotals', () => {
  it('adds each location value (row 6) and its share of the grand total (row 5)', () => {
    const t = countTotals([item('A', 2, [10, 0, 5]), item('B', 1, [0, 30, 5])], 3);
    expect(t.location_values).toEqual([20, 30, 15]);
    expect(t.total).toBe(65);
    expect(t.shares[1]).toBeCloseTo(30 / 65);
    expect(t.total_qty).toEqual([10, 30, 10]);
  });
  it('has blank shares when nothing is valued', () => {
    const t = countTotals([item('A', 0, [10])], 1);
    expect(t.total).toBe(0);
    expect(t.shares).toEqual([null]);
  });
});

describe('abc', () => {
  it('copies SUMIF(F, ">="&F): cumulative is the sum of every value at or above this one', () => {
    const rows = abc([{ value: 50 }, { value: 30 }, { value: 15 }, { value: 5 }]);
    expect(rows.map((r) => r.cumulative)).toEqual([50, 80, 95, 100]);
    expect(rows.map((r) => r.cumulative_pct)).toEqual([0.5, 0.8, 0.95, 1]);
    // A below 80%, B from 80% up to 95%, C from 95%
    expect(rows.map((r) => r.cls)).toEqual(['A', 'B', 'C', 'C']);
    expect(rows[1].share).toBe(0.3);
  });
  it('does not depend on row order', () => {
    const rows = abc([{ value: 5 }, { value: 50 }, { value: 15 }, { value: 30 }]);
    expect(rows.map((r) => r.cls)).toEqual(['C', 'A', 'C', 'B']);
  });
  it('gives tied items the same, higher cumulative, as SUMIF does', () => {
    const rows = abc([{ value: 70 }, { value: 10 }, { value: 10 }, { value: 10 }]);
    expect(rows.map((r) => r.cumulative)).toEqual([70, 100, 100, 100]);
    expect(rows.map((r) => r.cls)).toEqual(['A', 'C', 'C', 'C']);
  });
  it('puts zero-value items in C', () => {
    expect(abc([{ value: 60 }, { value: 30 }, { value: 10 }, { value: 0 }]).map((r) => r.cls)).toEqual(['A', 'B', 'C', 'C']);
  });
  it('is C with blank percentages when the total is zero (the Excel shows #DIV/0!)', () => {
    const [r] = abc([{ value: 0 }]);
    expect(r.cls).toBe('C');
    expect(r.share).toBeNull();
    expect(r.cumulative_pct).toBeNull();
  });
});

describe('abcSummary', () => {
  it('counts items and adds value per class', () => {
    const vals = [{ value: 50 }, { value: 30 }, { value: 15 }, { value: 5 }];
    const s = abcSummary(abc(vals).map((r, i) => ({ ...r, value: vals[i].value })));
    expect(s.A).toEqual({ count: 1, value: 50, share: 0.5 });
    expect(s.B).toEqual({ count: 1, value: 30, share: 0.3 });
    expect(s.C.count).toBe(2);
    expect(s.C.value).toBe(20);
  });
});

describe('checkItem', () => {
  const ok = { code: ' rm01020002 ', name: 'MILK CHOCOLATE ', unit: 'kg', avg_cost: 42, qty: [82750, 0, '', null, '1,000', 0] };
  it('cleans and accepts a good line; blank qty is 0', () => {
    const r = checkItem(ok, 6);
    expect(r.error).toBeUndefined();
    expect(r.item).toEqual({ code: 'RM01020002', name: 'MILK CHOCOLATE', unit: 'KG', avg_cost: 42, qty: [82750, 0, 0, 0, 1000, 0] });
  });
  it('rejects a bad code, name, unit, cost or qty in plain English', () => {
    expect(checkItem({ ...ok, code: '' }, 6).error).toMatch(/Code/);
    expect(checkItem({ ...ok, name: ' ' }, 6).error).toMatch(/Item name/);
    expect(checkItem({ ...ok, unit: 'BOX' }, 6).error).toMatch(/Unit must be one of/);
    expect(checkItem({ ...ok, avg_cost: '' }, 6).error).toMatch(/Average cost/);
    expect(checkItem({ ...ok, avg_cost: -1 }, 6).error).toMatch(/Average cost/);
    expect(checkItem({ ...ok, qty: [1, 2, 3, 4, 5, -6] }, 6).error).toMatch(/quantity/);
    expect(checkItem({ ...ok, qty: [1, 'x', 3, 4, 5, 6] }, 6).error).toMatch(/quantity/);
    expect(checkItem({ ...ok, qty: [1, 2] }, 6).error).toMatch(/6 quantities/);
  });
});

describe('parseCountSheet', () => {
  // Same layout as 'Inventory Count ': title, shares (5), totals (6), header (7), items from row 8.
  const rows: unknown[][] = [
    ['Physical Count All Warehouses 30-11-2026'],
    [], [], [],
    [null, null, null, null, 0.3],
    [null, null, null, null, 1000],
    ['New SKU', ' ITEM NAME', 'unit', 'Average Cost', 'Physical #WH Main Riyadh', null, 'Physical #WH Riyadh Production', null, 'J', null, 'K', null, 'M', null, 'O', null, 'Total'],
    ['CN01010001', 'STEVIANA SUGAR STICK', 'PCS', 0.10314, 158400, 16337, 0, 0, 64800, 0, 28800, 0, 33600, 0, 19200, 0, 304800],
    ['RM01060123', 'Strawberry Topping', 'KG', 120, 1195.8, null, 0, null, 416.3, null, 41.6, null, 96, null, 8],
    [null, null, null, null, null, 8110.38, null, 4297.17], // scratch formulas under the table
    ['CN01010001', 'Duplicate', 'PCS', 1, 1],
    ['PK1', 'Bad cost', 'PCS', 'abc', 1],
  ];
  it('reads code, name, unit, cost and the six location quantities (E, G, I, K, M, O)', () => {
    const r = parseCountSheet(rows, 6);
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toEqual({ code: 'CN01010001', name: 'STEVIANA SUGAR STICK', unit: 'PCS', avg_cost: 0.10314, qty: [158400, 0, 64800, 28800, 33600, 19200] });
    expect(r.items[1].qty).toEqual([1195.8, 0, 416.3, 41.6, 96, 8]);
  });
  it('skips rows with no code and no name, and reports duplicates and bad values with their row', () => {
    const r = parseCountSheet(rows, 6);
    expect(r.errors).toEqual([
      'Row 11 (CN01010001): this code is already on row 8.',
      'Row 12 (PK1): Average cost must be a number of 0 or more.',
    ]);
  });
  it('needs the header row', () => {
    expect(parseCountSheet([['x'], ['y']], 6).errors[0]).toMatch(/header/);
  });
  it('does not read the Items Classification layout (stock on hand in D) as a count', () => {
    const abcSheet = [['Items Classification'], [], ['Code', 'Item Discription', 'Unit', 'Stock on Hand ', 'Average Cost'], ['RM01020002', 'MILK', 'KG', 82750, 42]];
    const r = parseCountSheet(abcSheet, 6);
    expect(r.items).toEqual([]);
    expect(r.errors[0]).toMatch(/header/);
  });
  it('puts location k in column E + 2k', () => {
    expect([0, 1, 5].map(qtyColumn)).toEqual([4, 6, 14]);
  });
});
