// Packaging: what was packed, for which product, and the packaging material it used.
// Material use comes from each product's recipe (e.g. a 250 g bag uses one pouch, one label and 1/24 of a carton).
// Pure functions shared by the API, the screens and the Excel export.

export interface PackLine { date: string; product_id: number; quantity: number; roast_date: string | null }
export interface RecipeRow { product_id: number; material_id: number; per_unit: number }
export interface MaterialMove { material_id: number; date: string; kind: 'received' | 'count'; quantity: number }

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** Days the coffee rested between roasting and packing. */
export const restDays = (roastDate: string, packDate: string) => dayNo(packDate) - dayNo(roastDate);

/** Material used by packing (only packing after `after`, when given), by material id. */
export function materialUse(lines: PackLine[], recipe: RecipeRow[], after?: string) {
  const byProduct = new Map<number, RecipeRow[]>();
  for (const r of recipe) byProduct.set(r.product_id, [...(byProduct.get(r.product_id) ?? []), r]);
  const use = new Map<number, number>();
  for (const l of lines) {
    if (after && l.date <= after) continue;
    for (const r of byProduct.get(l.product_id) ?? []) use.set(r.material_id, (use.get(r.material_id) ?? 0) + l.quantity * r.per_unit);
  }
  return use;
}

/**
 * Stock of one material: the last count, plus what was received after it, minus what packing used after it.
 * A count is taken at the end of its day, so receipts and packing on the count date are already in it.
 */
export function materialStock(materialId: number, moves: MaterialMove[], lines: PackLine[], recipe: RecipeRow[]) {
  const mine = moves.filter((m) => m.material_id === materialId);
  const count = mine.filter((m) => m.kind === 'count').reduce<MaterialMove | null>((last, m) => (!last || m.date >= last.date ? m : last), null);
  const after = count?.date;
  const received = mine.filter((m) => m.kind === 'received' && (!after || m.date > after)).reduce((s, m) => s + m.quantity, 0);
  const used = materialUse(lines, recipe, after).get(materialId) ?? 0;
  return { stock: (count?.quantity ?? 0) + received - used, counted_on: count?.date ?? null, counted: count?.quantity ?? null, received, used };
}
