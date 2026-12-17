import { describe, expect, it } from 'vitest';
import { average, kpiStatus, pctVsTarget, scorecard, weightTotal, type KpiDef, type KpiValue } from './kpis-calc';

describe('average', () => {
  it('averages the months entered and ignores blanks, like AVERAGE(G:Q)', () => {
    expect(average([65, null, 61, null])).toBe(63);
  });
  it('is blank when no month has a value', () => {
    expect(average([null, null])).toBeNull();
  });
});

describe('pctVsTarget', () => {
  it('is average ÷ target when higher is better', () => {
    expect(pctVsTarget(63, 60, 'higher')).toBeCloseTo(1.05);
  });
  it('is target ÷ average when lower is better', () => {
    expect(pctVsTarget(0.013090909, 0.01, 'lower')).toBeCloseTo(0.76389, 4);
  });
  it('is blank without an average or when the divisor is zero', () => {
    expect(pctVsTarget(null, 60, 'higher')).toBeNull();
    expect(pctVsTarget(5, 0, 'higher')).toBeNull();
    expect(pctVsTarget(0, 0.01, 'lower')).toBeNull();
  });
});

describe('kpiStatus', () => {
  it('is Green from 100%, Yellow from 95%, otherwise Red', () => {
    expect(kpiStatus(1)).toBe('Green');
    expect(kpiStatus(1.2)).toBe('Green');
    expect(kpiStatus(0.95)).toBe('Yellow');
    expect(kpiStatus(0.9499)).toBe('Red');
    expect(kpiStatus(null)).toBeNull();
  });
  it('does not turn Yellow from floating-point noise when the average equals the target', () => {
    expect(kpiStatus(0.9999999999999999)).toBe('Green');
  });
});

describe('weightTotal', () => {
  it('adds the weights of the KPIs on the scorecard', () => {
    expect(weightTotal([{ weight: 0.1 }, { weight: 0.2 }, { weight: 0.7 }])).toBeCloseTo(1);
  });
});

// The sheet's eight KPIs, Jan to Nov 2026.
const defs: KpiDef[] = ([
  [1, 0.01, 'lower', 0.1],
  [2, 60, 'higher', 0.2],
  [3, 7.5, 'higher', 0.1],
  [4, 0.999, 'lower', 0.1],
  [5, 0.999, 'higher', 0.1],
  [6, 0.99, 'higher', 0.2],
  [7, 0.85, 'higher', 0.1],
  [8, 1, 'higher', 0.1],
] as const).map(([id, target, direction, weight]) => ({ id, target, direction, weight, active: 1 }));
const values: KpiValue[] = ([
  [1, [0.013, 0.014, 0.015, 0.013, 0.013, 0.012, 0.012, 0.013, 0.013, 0.013, 0.013]],
  [2, [65, 65, 62, 60, 60, 60, 62, 62, 65, 66, 66]],
  [3, [0.5, 0.5, 0.6, 0.7, 0.75, 0.8, 0.6, 0.6, 0.9, 0.9, 0.9]],
  [4, [0.98, 0.98, 0.99, 0.97, 0.98, 0.99, 0.98, 0.98, 0.99, 0.99, 0.99]],
  [5, [0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.99, 0.98, 0.98, 0.98]],
  [6, Array(11).fill(0.99)],
  [7, [0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.84, 0.85, 0.85]],
  [8, Array(11).fill(0.99)],
] as [number, number[]][]).flatMap(([id, vs]) => vs.map((value, i) => ({ kpi_id: id, month: `2026-${String(i + 1).padStart(2, '0')}`, value })));

describe('scorecard', () => {
  const s = scorecard(defs, values, '2026');

  it('lays out Jan to Dec per KPI with blanks for months without values', () => {
    expect(s.rows[1].months).toEqual([65, 65, 62, 60, 60, 60, 62, 62, 65, 66, 66, null]);
  });

  it('matches the sheet for every KPI except RM turns', () => {
    const pct = s.rows.map((r) => r.pct);
    const excel = [0.763888888888889, 1.05, null, 1.0156192236598889, 0.993993993993994, 1, 0.9989304812834222, 0.99];
    excel.forEach((e, i) => e != null && expect(pct[i]).toBeCloseTo(e, 9));
    expect(s.rows.map((r) => r.status)).toEqual(['Red', 'Green', 'Red', 'Green', 'Yellow', 'Green', 'Yellow', 'Yellow']);
  });

  it('averages RM turns from the months instead of the hardcoded 4', () => {
    expect(s.rows[2].average).toBeCloseTo(0.704545, 5);
    expect(s.rows[2].pct).toBeCloseTo(0.704545 / 7.5, 5);
  });

  it('gives the weighted overall achievement and the status counts', () => {
    // The sheet shows 93.96% with RM turns at 4; with the true average the RM term drops from 0.0533 to 0.0094.
    const excelWithFour = 0.9395765921159528;
    expect(s.overall).toBeCloseTo(excelWithFour - 0.1 * (4 / 7.5) + 0.1 * (0.704545454545 / 7.5), 9);
    expect(s.counts).toEqual({ Green: 3, Yellow: 3, Red: 2 });
    expect(s.weightTotal).toBeCloseTo(1);
  });

  it('only uses months up to a given month, for a year-to-date view', () => {
    const jan = scorecard(defs, values, '2026', 1);
    expect(jan.rows[1].months).toEqual([65, null, null, null, null, null, null, null, null, null, null, null]);
    expect(jan.rows[1].average).toBe(65);
  });

  it('leaves KPIs without values out of the overall, and is blank when none have values', () => {
    const one = scorecard(defs, values.filter((v) => v.kpi_id === 2), '2026');
    expect(one.overall).toBeCloseTo(1.05);
    expect(one.counts).toEqual({ Green: 1, Yellow: 0, Red: 0 });
    expect(scorecard(defs, [], '2026').overall).toBeNull();
  });

  it('keeps removed KPIs only for years where they have values', () => {
    const removed = defs.map((d) => (d.id === 8 ? { ...d, active: 0 } : d));
    expect(scorecard(removed, values, '2026').rows).toHaveLength(8);
    expect(scorecard(removed, values, '2027').rows.map((r) => r.kpi.id)).not.toContain(8);
  });
});
