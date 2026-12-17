import type { Direction, KpiValue } from '../../../../worker/wh/kpis-calc';

export { MONTHS, kpiStatus, scorecard, weightTotal } from '../../../../worker/wh/kpis-calc';
export type { Direction, KpiValue, Status } from '../../../../worker/wh/kpis-calc';

export type Unit = 'pct' | 'number' | 'sar';
export interface Kpi {
  id: number;
  category: string;
  goal: string;
  name: string;
  unit: Unit;
  target: number;
  direction: Direction;
  weight: number;
  sort_order: number;
  notes: string;
  active: number;
}
export interface KpiData { year: string; latest: string | null; years: string[]; kpis: Kpi[]; values: KpiValue[] }

export const UNITS: { key: Unit; label: string }[] = [
  { key: 'pct', label: '%' },
  { key: 'number', label: 'Number' },
  { key: 'sar', label: 'SAR' },
];
export const DIRECTION_LABEL: Record<Direction, string> = { higher: 'Higher is better', lower: 'Lower is better' };

const trim = (n: number) => String(+n.toFixed(6));
/** % KPIs are stored as fractions (0.013) and typed and shown as percentages (1.3). */
export const toInput = (v: number | null | undefined, unit: Unit) => (v == null ? '' : trim(unit === 'pct' ? v * 100 : v));
export function fromInput(s: string, unit: Unit): number | null | 'bad' {
  const t = s.replace(/[,%\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return 'bad';
  return unit === 'pct' ? +(n / 100).toFixed(10) : n;
}

const nf = (max: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: max });
export function fmtValue(v: number | null | undefined, unit: Unit) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (unit === 'pct') return `${nf(2).format(v * 100)}%`;
  if (unit === 'sar') return `SAR ${nf(0).format(v)}`;
  return nf(2).format(v);
}
export const fmtPct = (v: number | null | undefined, decimals = 1) =>
  v == null || !Number.isFinite(v) ? '—' : `${new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v * 100)}%`;

/** Excel number format for a KPI's values, for the export. */
export const excelFormat = (unit: Unit) => (unit === 'pct' ? '0.0%' : unit === 'sar' ? '#,##0' : '#,##0.00');
