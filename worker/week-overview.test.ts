import { describe, expect, it } from 'vitest';
import { buildOverview, type OverviewInput } from './week-overview';

// Week of Sunday 6 Dec 2026, with 11 weeks before it.
const W = '2026-12-06';
const sundays = Array.from({ length: 13 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 11, 6 - 7 * (12 - i)));
  return d.toISOString().slice(0, 10);
});
const day = (date: string, green: number, roasted: number, batches: Record<string, number> = {}, rejected = 0) => ({ date, green, roasted, rejected, batches });

function input(over: Partial<OverviewInput> = {}): OverviewInput {
  return {
    week: W,
    today: '2026-12-20',
    weeks: sundays.map((s, i) => ({ week_start: s, weekly_tons: s === W ? 55.4 : 40 + (i % 3), planned_tons: s === W ? 55.8 : 42, rejected_batches: 0, output_tons: s === W ? 47 : 32 })),
    days: [
      day('2026-12-06', 9000, 7560, { 'ESPRESSO GUJI': 120, 'DRIP P25': 60 }),
      day('2026-12-07', 10000, 8400, { 'ESPRESSO GUJI': 150, 'ETHI B2C': 50 }),
      day('2026-12-08', 9400, 7896, { 'ESPRESSO GUJI': 140, 'DRIP P25': 40 }),
      day('2026-12-09', 9000, 7560, { 'ESPRESSO GUJI': 100, 'COLOMBIA B2C': 80 }),
      day('2026-12-10', 9000, 7560, { 'ESPRESSO GUJI': 120, 'DRIP P25': 60 }),
      day('2026-12-11', 0, 0),
      day('2026-12-12', 9000, 7560, { 'ESPRESSO GUJI': 108, 'BRAZIL B2C': 80 }),
      // the week before, for the 12-week trend
      day('2026-11-30', 5000, 4200, { 'ESPRESSO GUJI': 100 }),
    ],
    dayOff: ['2026-12-11'],
    products: [
      { name: 'Espresso Ethiopia 1 kg', tons: 20, prev: 15 },
      { name: 'B2C Ethiopian 250 g', tons: 12, prev: 12 },
      { name: 'Drip Brazilian 1 kg', tons: 15, prev: 5 },
    ],
    stock: [
      { name: 'Brazilian Drip', kind: 'green', unit: 'kg', qty: 2220, doh: 2.1 },
      { name: 'Espresso', kind: 'green', unit: 'kg', qty: 42100, doh: 31 },
      { name: 'B2C Ethiopian', kind: 'roasted', unit: 'pcs', qty: 72032, doh: 25 },
      { name: 'V60', kind: 'roasted', unit: 'pcs', qty: 89, doh: null },
    ],
    orders: [{ description: '5 containers Lobo (Drip Brazilian)', supplier: 'Sucafina', eta: '2026-12-17', status: 'on_the_way' }],
    samples: [{ result: 'approved' }, { result: 'not_approved' }, { result: 'not_approved' }, { result: 'pending' }],
    b2b: { month: '2026-12', elapsed: 12 / 31, items: [
      { name: 'B2C Ethiopian 250 g', required: 1000, completed: 600 },
      { name: 'Passion Fruit 250 g', required: 300, completed: 0 },
    ] },
    ...over,
  };
}

describe('buildOverview', () => {
  const o = buildOverview(input());

  it('leads with green coffee roasted against plan, last week and the 8-week average', () => {
    expect(o.green).toEqual({ tons: 55.4, source: 'typed', sheet: 55.4 });
    expect(o.plan).toBe(55.8);
    expect(o.attainment).toBeCloseTo(99.28, 1);
    expect(o.prevGreen).toBe(42); // the week of 29 Nov: index 11 → 40 + (11 % 3)
    expect(o.change).toBeCloseTo(((55.4 - 42) / 42) * 100, 5);
    expect(o.verdict).toBe('55.4 t of green coffee roasted, 99% of the 55.8 t plan and 32% more than last week.');
  });

  it('shows what came out of the roaster, the roast loss and the batches', () => {
    expect(o.roasted).toBeCloseTo(46.536, 3);
    expect(o.loss).toBeCloseTo(16, 1);
    expect(o.batches).toBe(1108);
    expect(o.output).toEqual({ tons: 47, prev: 32 });
  });

  it('has the 12 weeks up to this one, and the seven days with the day off', () => {
    expect(o.trend).toHaveLength(12);
    expect(o.trend[11]).toEqual({ week: W, green: 55.4, plan: 55.8 });
    expect(o.days.map((d) => d.date)).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
    expect(o.days[5]).toMatchObject({ green: 0, off: true });
  });

  it('ranks the blends by batches and the products by tons', () => {
    expect(o.blends[0]).toEqual({ label: 'ESPRESSO GUJI', batches: 738, share: 738 / 1108 });
    expect(o.products.map((p) => p.name)).toEqual(['Espresso Ethiopia 1 kg', 'Drip Brazilian 1 kg', 'B2C Ethiopian 250 g']);
  });

  it('puts what needs attention first', () => {
    expect(o.insights[0]).toEqual({ tone: 'bad', text: 'Brazilian Drip (green) is down to 2.1 days on hand' });
    const texts = o.insights.map((i) => i.text);
    expect(texts).toContain('B2B December: 46% delivered with 39% of the month gone. Not started: Passion Fruit 250 g');
    expect(texts).toContain('Due in the next 7 days: 5 containers Lobo (Drip Brazilian), 17 Dec');
    expect(texts).toContain('4 green bean samples received: 1 approved, 2 not approved, 1 pending');
  });

  it('calls out the best week in 12', () => {
    expect(o.insights.map((i) => i.text)).toContain('Highest weekly roast in 12 weeks');
  });

  it('uses the batch sheet when weekly tons were not typed, and says so', () => {
    const weeks = input().weeks.map((w) => (w.week_start === W ? { ...w, weekly_tons: null } : w));
    const x = buildOverview(input({ weeks }));
    expect(x.green).toEqual({ tons: 55.4, source: 'sheet', sheet: 55.4 });
    expect(x.insights.map((i) => i.text)).toContain('Weekly tons are not entered yet; the batch sheet shows 55.4 t');
  });

  it('flags typed weekly tons that disagree with the batch sheet', () => {
    const weeks = input().weeks.map((w) => (w.week_start === W ? { ...w, weekly_tons: 43.6 } : w));
    expect(buildOverview(input({ weeks })).insights).toContainEqual({ tone: 'bad', text: 'Weekly tons typed as 43.6 t, but the batch sheet adds up to 55.4 t' });
  });

  it('reads a week in progress as so far, and a week without a plan without one', () => {
    const weeks = input().weeks.map((w) => (w.week_start === W ? { ...w, planned_tons: null } : w));
    const x = buildOverview(input({ weeks, today: '2026-12-09' }));
    expect(x.inProgress).toBe(true);
    expect(x.attainment).toBeNull();
    expect(x.verdict).toBe('55.4 t of green coffee roasted so far, 32% more than last week.');
  });

  it('says out of stock at zero, and keeps a long not-started list short', () => {
    const stock = [{ name: 'UFO Blend', kind: 'green', unit: 'kg', qty: 0, doh: 0 }];
    const items = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, required: 10, completed: 0 }));
    const texts = buildOverview(input({ stock, b2b: { month: '2026-12', elapsed: 0, items } })).insights.map((i) => i.text);
    expect(texts).toContain('UFO Blend (green) is out of stock');
    expect(texts).toContain('B2B December: 0% delivered with 0% of the month gone. Not started: A, B, C and 2 more');
  });

  it('reports rejections', () => {
    const days = input().days.map((d) => (d.date === '2026-12-07' ? { ...d, rejected: 25 } : d));
    expect(buildOverview(input({ days })).insights).toContainEqual({ tone: 'bad', text: '25 kg of green coffee rejected' });
  });
});
