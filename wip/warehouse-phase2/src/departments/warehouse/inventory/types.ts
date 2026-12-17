import { abc, category, itemLine, type AbcClass } from '../../../../worker/wh/inventory-calc';

export {
  ABC_B, ABC_C, CLASSES, UNITS, abc, abcSummary, category, countTotals, itemLine, parseCountSheet, qtyColumn,
  type AbcClass, type CountItem,
} from '../../../../worker/wh/inventory-calc';

export interface Location { id: number; name: string; sort_order: number }
export interface Item { id: number; code: string; name: string; unit: string; avg_cost: number; qty: number[] }
export interface CountData { month: string; latest: string | null; months: string[]; locations: Location[]; items: Item[] }

/** An item with its values worked out and its ABC class. */
export interface Line extends Item {
  category: string;
  values: number[];
  total_qty: number;
  value: number;
  share: number | null;
  cumulative: number;
  cumulative_pct: number | null;
  cls: AbcClass;
}

/** Every item of the month with values and class, in code order. */
export function lines(items: Item[]): Line[] {
  const base = items.map((i) => ({ ...i, category: category(i.code), ...itemLine(i) }));
  const cls = abc(base);
  return base.map((b, k) => ({ ...b, ...cls[k] }));
}

/** Highest value first; ties in code order, as the Items Classification sheet is sorted. */
export const byValue = (a: Line, b: Line) => b.value - a.value || a.code.localeCompare(b.code);

export const pct = (v: number | null | undefined, decimals = 1) =>
  v == null || !Number.isFinite(v) ? '—' : `${new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v * 100)}%`;

/** Average costs go down to five decimals in the sheet (e.g. 0.10314); show what is needed, at least two. */
export const fmtCost = (n: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 5 }).format(n);
/** Quantities are whole for most units; KG and LIT can carry decimals. */
export const fmtQty = (n: number) => (n === 0 ? '–' : new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n));
