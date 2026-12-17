// Packaging: what was packed, for which product, and the packaging material it used.
// Material use comes from each product's recipe (e.g. a 250 g bag uses one pouch, one label and 1/24 of a carton).
// Pure functions shared by the API, the screens and the Excel export.

export interface PackLine { date: string; product_id: number; quantity: number; roast_date: string | null }
/** One material in a product's recipe, in force from `from_date` until the product's next version. */
export interface RecipeRow { product_id: number; material_id: number; per_unit: number; from_date: string }
export interface MaterialMove { material_id: number; date: string; kind: 'received' | 'count'; quantity: number }

const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** Days the coffee rested between roasting and packing. */
export const restDays = (roastDate: string, packDate: string) => dayNo(packDate) - dayNo(roastDate);

/**
 * The recipe version in force for a product on a date: the latest version from on or before it.
 * Packing before the first version uses the first version, so a recipe set up late still counts earlier packing.
 */
export function recipeOn(recipe: RecipeRow[], productId: number, date: string) {
  const versions = [...new Set(recipe.filter((r) => r.product_id === productId).map((r) => r.from_date))].sort();
  if (!versions.length) return null;
  const from = versions.filter((v) => v <= date).pop() ?? versions[0];
  return { from_date: from, rows: recipe.filter((r) => r.product_id === productId && r.from_date === from) };
}

/** Material used by packing (only packing on or after `from`, when given), by material id. */
export function materialUse(lines: PackLine[], recipe: RecipeRow[], from?: string) {
  const use = new Map<number, number>();
  for (const l of lines) {
    if (from && l.date < from) continue;
    for (const r of recipeOn(recipe, l.product_id, l.date)?.rows ?? []) use.set(r.material_id, (use.get(r.material_id) ?? 0) + l.quantity * r.per_unit);
  }
  return use;
}

/**
 * Stock of one material: the last count, plus what was received from that day on, minus what packing used from that day on.
 * A count is taken at the start of its day, before that day's deliveries and packing. Moves come in the order they
 * were entered, so of two counts on one day the later one wins.
 */
export function materialStock(materialId: number, moves: MaterialMove[], lines: PackLine[], recipe: RecipeRow[]) {
  const mine = moves.filter((m) => m.material_id === materialId);
  const count = mine.filter((m) => m.kind === 'count').reduce<MaterialMove | null>((last, m) => (!last || m.date >= last.date ? m : last), null);
  const from = count?.date;
  const received = mine.filter((m) => m.kind === 'received' && (!from || m.date >= from)).reduce((s, m) => s + m.quantity, 0);
  const used = materialUse(lines, recipe, from).get(materialId) ?? 0;
  return { stock: (count?.quantity ?? 0) + received - used, counted_on: count?.date ?? null, counted: count?.quantity ?? null, received, used };
}
