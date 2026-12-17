import type { Fig, Line, LineMonth } from '../../../../worker/wh/b2b-calc';

export { MONTHS, VAT_RATE, latestMonth, lineTable, monthKey, reconcile, yearTable } from '../../../../worker/wh/b2b-calc';
export type { Fig, Line, LineMonth } from '../../../../worker/wh/b2b-calc';

export interface Customer { id: number; name: string; erp_name: string; active: number; sort_order: number }
export interface Product extends Customer { category: string }
export interface B2BData {
  year: string;
  years: string[];
  latest: string | null;
  latest_in_year: string | null;
  customers: Customer[];
  products: Product[];
  customer_months: Fig[];
  product_months: Fig[];
  lines: Line[];
  line_months: LineMonth[];
}

const nf = (d: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Blank cells show as nothing; zero shows as 0. */
export const cell = (v: number | null | undefined, d = 0) => (v == null || !Number.isFinite(v) ? '' : nf(d).format(v));
export const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${nf(1).format(v * 100)}%`);
/** Compact SAR for chart axes: 1.5M, 820k. */
export function short(v: number) {
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${Math.round(v / 1e3)}k`;
  return String(Math.round(v));
}

/** What is typed in a number box: blank is null, commas and spaces are ignored. */
export function fromInput(s: string | number | null | undefined): number | null | 'bad' {
  const t = String(s ?? '').replace(/[,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : 'bad';
}
export const toInput = (v: number | null | undefined) => (v == null ? '' : String(+v.toFixed(4)));
