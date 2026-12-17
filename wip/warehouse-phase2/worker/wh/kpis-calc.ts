// The KPIs sheet's formulas (Warehouse KPI scorecard). Shared by the API, the screen and the Excel export.

export type Direction = 'higher' | 'lower';
export type Status = 'Green' | 'Yellow' | 'Red';

/** What the scorecard needs from a KPI definition; the full row has more fields. */
export interface KpiDef { id: number; target: number; direction: Direction; weight: number; active: number }
export interface KpiValue { kpi_id: number; month: string; value: number }

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Average column: AVERAGE of the months entered, blank months ignored; blank when none. */
export function average(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** % vs Target: target ÷ average when lower is better, otherwise average ÷ target. Blank instead of a division by zero. */
export function pctVsTarget(avg: number | null, target: number, direction: Direction): number | null {
  if (avg == null) return null;
  const [top, bottom] = direction === 'lower' ? [target, avg] : [avg, target];
  return bottom ? top / bottom : null;
}

/** Status: Green from 100%, Yellow from 95%, otherwise Red. Rounded first so 99.99999…% from float noise counts as 100%. */
export function kpiStatus(pct: number | null): Status | null {
  if (pct == null) return null;
  const p = Math.round(pct * 1e6) / 1e6;
  return p >= 1 ? 'Green' : p >= 0.95 ? 'Yellow' : 'Red';
}

export const weightTotal = (kpis: { weight: number }[]) => kpis.reduce((t, k) => t + k.weight, 0);

/**
 * The whole sheet for one year: per KPI the Jan..Dec values, Average, % vs Target and Status, then the summary panel
 * (weighted overall achievement and Green/Yellow/Red counts). `upTo` (1-12) limits it to Jan..that month.
 * KPIs on the card: the active ones, plus removed ones that have values in that year.
 */
export function scorecard<K extends KpiDef>(kpis: K[], values: KpiValue[], year: string, upTo = 12) {
  const byKpi = new Map<number, (number | null)[]>();
  for (const v of values) {
    const m = Number(v.month.slice(5, 7));
    if (v.month.slice(0, 4) !== year || m > upTo) continue;
    if (!byKpi.has(v.kpi_id)) byKpi.set(v.kpi_id, Array(12).fill(null));
    byKpi.get(v.kpi_id)![m - 1] = v.value;
  }
  const rows = kpis
    .filter((k) => k.active || byKpi.has(k.id))
    .map((kpi) => {
      const months = byKpi.get(kpi.id) ?? Array(12).fill(null);
      const avg = average(months);
      const pct = pctVsTarget(avg, kpi.target, kpi.direction);
      return { kpi, months, average: avg, pct, status: kpiStatus(pct) };
    });
  // SUMPRODUCT(weight, %) / SUM(weight), over the KPIs that have a % (the sheet counted a blank % as 0).
  const scored = rows.filter((r) => r.pct != null);
  const w = weightTotal(scored.map((r) => r.kpi));
  const overall = w ? scored.reduce((t, r) => t + r.kpi.weight * r.pct!, 0) / w : null;
  const counts = { Green: 0, Yellow: 0, Red: 0 };
  for (const r of rows) if (r.status) counts[r.status]++;
  return { rows, overall, counts, weightTotal: weightTotal(rows.map((r) => r.kpi)) };
}
