// B2B: how much of each B2B item was produced in a month (from daily production) against how much was sold
// (typed in per month). Pure functions shared by the API and the screens.

export interface B2BProduct { id: number; code: string; name: string; unit: 'kg' | 'pcs' | 'L'; b2b: number }
export interface B2BRow<P extends B2BProduct = B2BProduct> { product: P; produced: number; sold: number | null; difference: number | null }

/**
 * One row per B2B item, plus any other item that has sales saved for the month (`saved`, by default the same as
 * `sold`), so an item no longer marked B2B keeps its row while its sales are being changed or cleared.
 */
export function b2bRows<P extends B2BProduct>(
  products: P[],
  produced: Record<number, number>,
  sold: Record<number, number>,
  saved: Record<number, number> = sold,
): B2BRow<P>[] {
  return products
    .filter((p) => p.b2b || saved[p.id] != null)
    .map((p) => {
      const made = produced[p.id] ?? 0;
      const s = sold[p.id] ?? null;
      return { product: p, produced: made, sold: s, difference: s == null ? null : made - s };
    });
}

/** Totals per unit (kg, pieces and litres are not added together). The difference is total produced minus total sold. */
export function b2bTotals(rows: B2BRow[]) {
  const by = new Map<string, { unit: string; produced: number; sold: number; difference: number }>();
  for (const r of rows) {
    const t = by.get(r.product.unit) ?? { unit: r.product.unit, produced: 0, sold: 0, difference: 0 };
    t.produced += r.produced;
    t.sold += r.sold ?? 0;
    by.set(r.product.unit, t);
  }
  return [...by.values()].map((t) => ({ ...t, difference: t.produced - t.sold }));
}
