import { describe, expect, it } from 'vitest';
import { b2bRows, b2bTotals } from './b2b';

const P = (id: number, unit: 'kg' | 'pcs' | 'L', b2b = 1) => ({ id, code: `C${id}`, name: `Item ${id}`, unit, b2b });

describe('b2bRows', () => {
  it('gives required, completed, what is left and % done per B2B item', () => {
    const rows = b2bRows([P(1, 'pcs'), P(2, 'pcs')], { 1: { required: 83880, completed: 55224 } });
    expect(rows[0]).toMatchObject({ required: 83880, completed: 55224, remaining: 28656 });
    expect(rows[0].pct).toBeCloseTo(65.84, 2);
    expect(rows[1]).toMatchObject({ required: null, completed: null, remaining: null, pct: null });
  });
  it('shows more completed than required as a negative remaining and over 100%', () => {
    const [r] = b2bRows([P(1, 'pcs')], { 1: { required: 41490, completed: 46540 } });
    expect(r.remaining).toBe(-5050);
    expect(r.pct).toBeGreaterThan(100);
  });
  it('counts nothing completed yet as 0, and has no % without a target', () => {
    expect(b2bRows([P(1, 'pcs')], { 1: { required: 120, completed: null } })[0]).toMatchObject({ remaining: 120, pct: 0 });
    expect(b2bRows([P(1, 'pcs')], { 1: { required: null, completed: 50 } })[0]).toMatchObject({ remaining: null, pct: null });
    expect(b2bRows([P(1, 'pcs')], { 1: { required: 0, completed: 0 } })[0]).toMatchObject({ remaining: 0, pct: null });
  });
  it('leaves out items not marked B2B, unless they have figures saved for the month', () => {
    const rows = b2bRows([P(1, 'kg', 0), P(2, 'kg', 0), P(3, 'kg')], { 2: { required: 4, completed: null } });
    expect(rows.map((r) => r.product.id)).toEqual([2, 3]);
  });
  it('keeps a row for saved figures while they are being cleared', () => {
    const rows = b2bRows([P(2, 'kg', 0)], {}, { 2: { required: 4, completed: 1 } });
    expect(rows).toEqual([{ product: P(2, 'kg', 0), required: null, completed: null, remaining: null, pct: null }]);
  });
});

describe('b2bTotals', () => {
  it("adds up per unit; extra pieces on one item do not fill another item's target", () => {
    const rows = b2bRows([P(1, 'pcs'), P(2, 'pcs'), P(3, 'kg')], { 1: { required: 100, completed: 60 }, 2: { required: 50, completed: 90 }, 3: { required: 10, completed: null } });
    const [pcs, kg] = b2bTotals(rows);
    expect(pcs).toMatchObject({ unit: 'pcs', required: 150, completed: 150, remaining: 40 }); // item 1 still needs 40
    expect(pcs.pct).toBeCloseTo((110 / 150) * 100); // 60 + 50 (item 2 counts to its target)
    expect(kg).toEqual({ unit: 'kg', required: 10, completed: 0, remaining: 10, pct: 0 });
  });
});
