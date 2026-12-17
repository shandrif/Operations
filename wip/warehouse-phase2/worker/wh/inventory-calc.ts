// The formulas of the 'Inventory Count ' and 'Items Classification' sheets, and the checks on a count upload.
// Shared by the API, the screens, the upload reader and the Excel export. Only qty and average cost are stored.

/** Units the workbook uses (column C). */
export const UNITS = ['PCS', 'KG', 'SRV', 'LIT', 'ROL', 'PK'] as const;
/** 'Items Classification' J: C from 95% cumulative, B from 80%, otherwise A. */
export const ABC_B = 0.8;
export const ABC_C = 0.95;
export type AbcClass = 'A' | 'B' | 'C';
export const CLASSES: AbcClass[] = ['A', 'B', 'C'];
/** Most items an upload may hold. */
export const MAX_ITEMS = 5000;

/** Item group from the first two letters of the code. */
export const CATEGORIES: Record<string, string> = {
  RM: 'Raw materials', PK: 'Packaging', CN: 'Consumables', FG: 'Finished goods', WP: 'Roasted coffee', SP: 'Spare parts', FA: 'Fixed assets',
};
export const category = (code: string) => CATEGORIES[code.slice(0, 2).toUpperCase()] ?? 'Other';

/** Trimmed, single-spaced, and the English part only when Arabic follows a slash (the app is English only). */
export const cleanName = (s: string) =>
  s.replace(/\s*\/[^/]*[؀-ۿ].*$/s, '').replace(/\s+/g, ' ').trim();

/** One item in one month: its average cost and qty per count location, in the locations' order. */
export interface CountItem {
  code: string;
  name: string;
  unit: string;
  avg_cost: number;
  qty: number[];
}

/** Per location value = qty x cost (F = E x D ...), total qty Q = E+G+I+K+M+O, item value = Q x D (Items Classification F). */
export function itemLine(i: CountItem) {
  const values = i.qty.map((q) => q * i.avg_cost);
  const total_qty = i.qty.reduce((t, q) => t + q, 0);
  return { values, total_qty, value: total_qty * i.avg_cost };
}

/** Rows 5 and 6: value per location, its share of the grand total, and the grand total (Q6). */
export function countTotals(items: CountItem[], nLocations: number) {
  const location_values = Array.from({ length: nLocations }, () => 0);
  const total_qty = Array.from({ length: nLocations }, () => 0);
  for (const i of items)
    for (let k = 0; k < nLocations; k++) {
      location_values[k] += (i.qty[k] ?? 0) * i.avg_cost;
      total_qty[k] += i.qty[k] ?? 0;
    }
  const total = location_values.reduce((t, v) => t + v, 0);
  return { location_values, total_qty, total, shares: location_values.map((v) => (total ? v / total : null)) };
}

/**
 * Items Classification G to J for each value, in the order given: share = F / total, cumulative = SUMIF(F, ">="&F)
 * (every value at or above this one, so ties share the higher figure), cumulative % and class.
 * With a total of 0 the sheet shows #DIV/0!; here the percentages are blank and the class is C.
 */
export function abc(rows: { value: number }[]) {
  const total = rows.reduce((t, r) => t + r.value, 0);
  const sorted = rows.map((r) => r.value).sort((a, b) => b - a);
  const atOrAbove = new Map<number, number>();
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run += sorted[i];
    if (i === sorted.length - 1 || sorted[i + 1] !== sorted[i]) atOrAbove.set(sorted[i], run);
  }
  return rows.map((r) => {
    const cumulative = atOrAbove.get(r.value)!;
    const cumulative_pct = total ? cumulative / total : null;
    const cls: AbcClass = cumulative_pct == null || cumulative_pct >= ABC_C ? 'C' : cumulative_pct >= ABC_B ? 'B' : 'A';
    return { share: total ? r.value / total : null, cumulative, cumulative_pct, cls };
  });
}

/** Items and value per class, and the class's share of all value. */
export function abcSummary(rows: { value: number; cls: AbcClass }[]) {
  const total = rows.reduce((t, r) => t + r.value, 0);
  const out = {} as Record<AbcClass, { count: number; value: number; share: number | null }>;
  for (const k of CLASSES) {
    const mine = rows.filter((r) => r.cls === k);
    const value = mine.reduce((t, r) => t + r.value, 0);
    out[k] = { count: mine.length, value, share: total ? value / total : null };
  }
  return out;
}

// ---------- checking a line (upload preview and the API use the same rules) ----------

const toNum = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v.replace(/,/g, '').trim());
  return NaN;
};
const isQty = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1e12;

/** Clean one line and say what is wrong with it, if anything. Blank quantities count as 0; the cost is required. */
export function checkItem(raw: { code?: unknown; name?: unknown; unit?: unknown; avg_cost?: unknown; qty?: unknown }, nLocations: number): { item?: CountItem; error?: string } {
  const code = typeof raw.code === 'string' || typeof raw.code === 'number' ? String(raw.code).trim().toUpperCase() : '';
  if (!/^[A-Z0-9][A-Z0-9-]{0,29}$/.test(code)) return { error: 'Code must be letters and digits, up to 30.' };
  const name = typeof raw.name === 'string' || typeof raw.name === 'number' ? cleanName(String(raw.name)) : '';
  if (!name) return { error: 'Item name is required.' };
  if (name.length > 200) return { error: 'Item name is too long.' };
  const unit = typeof raw.unit === 'string' ? raw.unit.trim().toUpperCase() : '';
  if (!(UNITS as readonly string[]).includes(unit)) return { error: `Unit must be one of ${UNITS.join(', ')}.` };
  const avg_cost = toNum(raw.avg_cost);
  if (avg_cost == null || !isQty(avg_cost)) return { error: 'Average cost must be a number of 0 or more.' };
  if (!Array.isArray(raw.qty) || raw.qty.length !== nLocations) return { error: `Send ${nLocations} quantities, one per location.` };
  const qty: number[] = [];
  for (const v of raw.qty) {
    const n = toNum(v) ?? 0;
    if (!isQty(n)) return { error: 'Each quantity must be a number of 0 or more.' };
    qty.push(n);
  }
  return { item: { code, name, unit, avg_cost, qty } };
}

// ---------- reading the 'Inventory Count ' layout ----------

/** Column (0-based) of location k: E, G, I, K, M, O, a value column between each. */
export const qtyColumn = (k: number) => 4 + 2 * k;
const HEADER_A = /^(new\s*sku|sku|code|item\s*code)$/i;
const HEADER_D = /average\s*cost/i;

/**
 * Rows of a sheet in the 'Inventory Count ' layout (rows[0] is row 1; cells are plain values) into checked lines.
 * The header row is the first with 'New SKU' (or 'Code') in column A and 'Average Cost' in D; items follow it. (D is
 * checked so the 'Items Classification' sheet, stock on hand in D, is never read as a count.) Rows with no code and
 * no name are skipped (the sheet has scratch formulas under the table).
 */
export function parseCountSheet(rows: unknown[][], nLocations: number) {
  const items: CountItem[] = [];
  const errors: string[] = [];
  const h = rows.slice(0, 30).findIndex((r) => typeof r?.[0] === 'string' && HEADER_A.test(r[0].trim()) && typeof r[3] === 'string' && HEADER_D.test(r[3]));
  if (h < 0) return { items, errors: ['No header row found: it needs "New SKU" in column A and "Average Cost" in column D, as in the template.'] };
  const seen = new Map<string, number>();
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const blank = (v: unknown) => v == null || (typeof v === 'string' && !v.trim());
    if (blank(r[0]) && blank(r[1])) continue;
    const rowNo = i + 1;
    const code = String(r[0] ?? '').trim().toUpperCase();
    const res = checkItem({ code: r[0] ?? '', name: r[1], unit: r[2], avg_cost: r[3], qty: Array.from({ length: nLocations }, (_, k) => r[qtyColumn(k)]) }, nLocations);
    if (res.error) {
      errors.push(`Row ${rowNo}${code ? ` (${code})` : ''}: ${res.error}`);
      continue;
    }
    const first = seen.get(res.item!.code);
    if (first) {
      errors.push(`Row ${rowNo} (${code}): this code is already on row ${first}.`);
      continue;
    }
    seen.set(res.item!.code, rowNo);
    items.push(res.item!);
  }
  return { items, errors };
}
