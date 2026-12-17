import { describe, expect, it } from 'vitest';
import { b2bRows, b2bTotals } from './b2b';

const P = (id: number, unit: 'kg' | 'pcs' | 'L', b2b = 1) => ({ id, code: `C${id}`, name: `Item ${id}`, unit, b2b });

describe('b2bRows', () => {
  it('gives produced, sold and the difference per B2B item', () => {
    const rows = b2bRows([P(1, 'kg'), P(2, 'pcs')], { 1: 500, 2: 1200 }, { 1: 420 });
    expect(rows).toEqual([
      { product: P(1, 'kg'), produced: 500, sold: 420, difference: 80 },
      { product: P(2, 'pcs'), produced: 1200, sold: null, difference: null },
    ]);
  });
  it('shows a negative difference when more was sold than produced', () => {
    expect(b2bRows([P(1, 'kg')], {}, { 1: 30 })[0]).toMatchObject({ produced: 0, sold: 30, difference: -30 });
  });
  it('leaves out items not marked B2B, unless they have sales saved for the month', () => {
    const rows = b2bRows([P(1, 'kg', 0), P(2, 'kg', 0), P(3, 'kg')], { 1: 10, 2: 5 }, { 2: 4 });
    expect(rows.map((r) => r.product.id)).toEqual([2, 3]);
  });
  it('keeps a row for saved sales while they are being cleared', () => {
    const rows = b2bRows([P(2, 'kg', 0)], { 2: 5 }, {}, { 2: 4 });
    expect(rows).toEqual([{ product: P(2, 'kg', 0), produced: 5, sold: null, difference: null }]);
  });
});

describe('b2bTotals', () => {
  it('adds up per unit, and the difference is total produced minus total sold', () => {
    const rows = b2bRows([P(1, 'kg'), P(2, 'kg'), P(3, 'pcs')], { 1: 500, 2: 100, 3: 40 }, { 1: 420, 3: 50 });
    expect(b2bTotals(rows)).toEqual([
      { unit: 'kg', produced: 600, sold: 420, difference: 180 },
      { unit: 'pcs', produced: 40, sold: 50, difference: -10 },
    ]);
  });
});
