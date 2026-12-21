// B2B: each B2B item's target for the month (pieces required) against what was completed, both typed in each
// month, as in the roastery's B2B target sheet. Pure functions shared by the API and the screens.

export interface B2BProduct { id: number; code: string; name: string; unit: 'kg' | 'pcs' | 'L'; b2b: number }
export interface B2BLine { required: number | null; completed: number | null }
export interface B2BRow<P extends B2BProduct = B2BProduct> extends B2BLine {
  product: P;
  /** Required minus completed; below zero means more was completed than required. Null until a target is set. */
  remaining: number | null;
  /** Completed as a share of required, in %. Null until a target above zero is set. */
  pct: number | null;
}

const row = <P extends B2BProduct>(product: P, l: B2BLine | undefined): B2BRow<P> => {
  const required = l?.required ?? null;
  const completed = l?.completed ?? null;
  return {
    product,
    required,
    completed,
    remaining: required == null ? null : required - (completed ?? 0),
    pct: required ? ((completed ?? 0) / required) * 100 : null,
  };
};

/**
 * One row per B2B item, plus any other item with figures saved for the month (`saved`, by default the same as
 * `lines`), so an item no longer marked B2B keeps its row while its figures are being changed or cleared.
 */
export function b2bRows<P extends B2BProduct>(products: P[], lines: Record<number, B2BLine>, saved: Record<number, B2BLine> = lines): B2BRow<P>[] {
  return products.filter((p) => p.b2b || saved[p.id]).map((p) => row(p, lines[p.id]));
}

/**
 * Totals per unit (kg, pieces and litres are not added together). Extra pieces on one item do not fill another
 * item's target, so what is left adds up only what each item still needs, and % done counts each item at most to
 * its target.
 */
export function b2bTotals(rows: B2BRow[]) {
  const by = new Map<string, { unit: string; required: number; completed: number; remaining: number; towards: number }>();
  for (const r of rows) {
    const t = by.get(r.product.unit) ?? { unit: r.product.unit, required: 0, completed: 0, remaining: 0, towards: 0 };
    t.required += r.required ?? 0;
    t.completed += r.completed ?? 0;
    if (r.required != null) {
      t.remaining += Math.max(r.remaining!, 0);
      t.towards += Math.min(r.completed ?? 0, r.required);
    }
    by.set(r.product.unit, t);
  }
  return [...by.values()].map(({ towards, ...t }) => ({ ...t, pct: t.required ? (towards / t.required) * 100 : null }));
}
