import { describe, expect, it } from 'vitest';
import { lineKg, summarise, type Blend, type RoastDay, type RoastLine } from './roast-calc';

const blends: Blend[] = [
  { id: 1, name: 'Espresso Guji', grp: 'espresso', green_kg: 50, roasted_kg: 42, machine_id: 1, active: 1 },
  { id: 2, name: 'Drip P60', grp: 'drip', green_kg: 50, roasted_kg: 42, machine_id: 1, active: 1 },
  { id: 3, name: 'Drip P25', grp: 'drip', green_kg: 20, roasted_kg: 17, machine_id: null, active: 1 },
  { id: 4, name: 'Ethiopia B2C', grp: 'other', green_kg: 50, roasted_kg: 42, machine_id: null, active: 1 },
];
// Each line keeps the kg a batch, minutes and staff it was saved with.
const line = (date: string, blend_id: number, batches: number, green = 50, roasted = 42, minutes: number | null = 15, staff: number | null = 2): RoastLine => ({
  date, blend_id, batches, green_per_batch: green, roasted_per_batch: roasted, minutes, staff,
});

describe('lineKg', () => {
  it('multiplies batches by the kg a batch it was saved with', () => {
    expect(lineKg(line('2026-12-01', 3, 184, 20, 17))).toEqual({ green_kg: 3680, roasted_kg: 3128 });
    expect(lineKg(line('2026-12-01', 2, 38.5, 50, 42))).toEqual({ green_kg: 1925, roasted_kg: 1617 });
  });
});

describe('summarise', () => {
  // Like the sheet's 3 and 8 Dec 2026, plus a rejection
  const lines = [
    line('2026-12-03', 3, 136, 20, 17, null, null),
    line('2026-12-03', 4, 97, 50, 42, null, null),
    line('2026-12-08', 1, 29),
    line('2026-12-08', 4, 80, 50, 42, null, null),
    line('2026-12-08', 2, 111),
  ];
  const days: RoastDay[] = [
    { date: '2026-12-08', rejection_kg: 25, note: 'GOOD' },
    { date: '2026-12-09', rejection_kg: null, note: 'No roasting' },
  ];
  const s = summarise(blends, lines, days);

  it('adds up the period like the sheet: batches, roasted, green and rejection', () => {
    expect(s.total.batches).toBe(453);
    expect(s.total.roasted_kg).toBe(136 * 17 + 97 * 42 + 29 * 42 + 80 * 42 + 111 * 42);
    expect(s.total.green_kg).toBe(136 * 20 + 97 * 50 + 29 * 50 + 80 * 50 + 111 * 50);
    expect(s.total.rejection_kg).toBe(25);
    expect(s.total.green_in_kg).toBe(s.total.green_kg + 25); // all consumption: batches plus rejection
    expect(s.total.yield_pct).toBeCloseTo((s.total.roasted_kg / s.total.green_in_kg) * 100);
  });

  it('gives each blend its batches, kg and share of green', () => {
    const eth = s.blends.find((b) => b.blend_id === 4)!;
    expect(eth).toMatchObject({ name: 'Ethiopia B2C', grp: 'other', batches: 177, roasted_kg: 177 * 42, green_kg: 177 * 50 });
    expect(eth.share_pct).toBeCloseTo((177 * 50 / s.total.green_kg) * 100);
    expect(s.blends.map((b) => b.blend_id)).toEqual([1, 2, 3, 4]); // in blend order, only blends roasted
  });

  it('totals espresso and drip apart, like the sheet', () => {
    expect(s.groups.espresso).toMatchObject({ batches: 29, roasted_kg: 29 * 42, green_kg: 29 * 50 });
    expect(s.groups.drip).toMatchObject({ batches: 247, roasted_kg: 136 * 17 + 111 * 42, green_kg: 136 * 20 + 111 * 50 });
    expect(s.groups.drip.share_pct).toBeCloseTo(((136 * 20 + 111 * 50) / s.total.green_kg) * 100);
  });

  it('lists each day with its batches by blend, rejection and note', () => {
    expect(s.days.map((d) => d.date)).toEqual(['2026-12-03', '2026-12-08', '2026-12-09']);
    const d8 = s.days[1];
    expect(d8).toMatchObject({ batches: 220, rejection_kg: 25, note: 'GOOD', roasted_kg: 220 * 42 });
    expect(d8.green_in_kg).toBe(220 * 50 + 25);
    expect(d8.by_blend).toEqual({ 1: 29, 4: 80, 2: 111 });
    expect(s.days[2]).toMatchObject({ batches: 0, note: 'No roasting' });
  });

  it('works out kg per machine hour and labour hour only from lines with minutes and staff', () => {
    // Lines with minutes: Guji 29 and Drip P60 111 batches at 15 minutes, 2 staff
    const hours = (140 * 15) / 60;
    expect(s.total.machine_hours).toBeCloseTo(hours);
    expect(s.total.kg_per_machine_hour).toBeCloseTo((140 * 42) / hours);
    expect(s.total.labour_hours).toBeCloseTo(hours * 2);
    expect(s.total.kg_per_labour_hour).toBeCloseTo((140 * 42) / (hours * 2));
  });

  it('leaves figures blank when nothing is known', () => {
    const e = summarise(blends, [], []);
    expect(e.total).toMatchObject({ batches: 0, roasted_kg: 0, yield_pct: null, kg_per_machine_hour: null, kg_per_labour_hour: null });
    expect(e.groups.espresso.share_pct).toBeNull();
  });
});
