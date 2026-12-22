import { describe, expect, it } from 'vitest';
import type { Overview } from './week-overview';
import { asTest, lowStockChange, lowStockEmail, orderReminderEmail, resetEmail, riyadhDate, testEmail, weeklyEmail, welcomeEmail } from './emails';

const URL = 'https://ops.hmreport.com';

describe('riyadhDate', () => {
  it('is the date in Riyadh (UTC+3), not UTC', () => {
    expect(riyadhDate(new Date('2026-12-12T20:59:00Z'))).toBe('2026-12-12');
    expect(riyadhDate(new Date('2026-12-12T21:00:00Z'))).toBe('2026-12-13');
  });
});

describe('lowStockChange', () => {
  const g = (id: number, doh: number | null) => ({ id, doh });
  it('alerts only groups that newly fall under the low line', () => {
    const r = lowStockChange([g(1, 3), g(2, 5), g(3, 20)], new Set([2]), 7);
    expect(r.newlyLow).toEqual([1]);
    expect(r.recovered).toEqual([]);
  });
  it('clears groups that recover, so they can alert again later', () => {
    const r = lowStockChange([g(1, 7), g(2, 30)], new Set([1, 2]), 7);
    expect(r.newlyLow).toEqual([]);
    expect(r.recovered).toEqual([1, 2]);
  });
  it('ignores groups without a target', () => {
    expect(lowStockChange([g(1, null)], new Set(), 7)).toEqual({ newlyLow: [], recovered: [] });
    expect(lowStockChange([g(1, null)], new Set([1]), 7)).toEqual({ newlyLow: [], recovered: [1] });
  });
});

describe('account emails', () => {
  it('welcome email carries the sign-in link, email and temporary password', () => {
    const m = welcomeEmail({ name: 'Ashir', email: 'a@x.sa', password: 'Tmp123', url: URL, department: 'Roastery' });
    expect(m.subject).toBe('Your HM Operations account');
    for (const s of [m.html, m.text]) {
      expect(s).toContain(URL);
      expect(s).toContain('a@x.sa');
      expect(s).toContain('Tmp123');
    }
    expect(m.text).toContain('Roastery');
  });
  it('reset email carries the new temporary password', () => {
    const m = resetEmail({ name: 'Ashir', email: 'a@x.sa', password: 'New456', url: URL });
    expect(m.subject).toBe('Your HM Operations password was reset');
    expect(m.text).toContain('New456');
  });
  it('escapes names in HTML', () => {
    const m = welcomeEmail({ name: '<b>x</b>', email: 'a@x.sa', password: 'p', url: URL, department: null });
    expect(m.html).not.toContain('<b>x</b>');
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('alert emails', () => {
  it('low stock lists each group with its days on hand', () => {
    const m = lowStockEmail({
      date: '2026-12-15',
      url: URL,
      groups: [{ name: 'Brazilian Drip', kind: 'green', qty: 3870, unit: 'kg', doh: 2.15 }],
    });
    expect(m.subject).toBe('Low stock: Brazilian Drip');
    expect(m.text).toContain('Brazilian Drip (green): 3,870 kg, 2.2 days');
    expect(m.html).toContain(`${URL}/d/roastery/stock`);
  });
  it('low stock subject counts several groups', () => {
    const grp = { kind: 'green', qty: 0, unit: 'kg', doh: 0 };
    const m = lowStockEmail({ date: '2026-12-15', url: URL, groups: [{ ...grp, name: 'A' }, { ...grp, name: 'B' }] });
    expect(m.subject).toBe('Low stock: 2 groups under 7 days');
  });
  it('order reminder names the order and arrival date', () => {
    const m = orderReminderEmail({
      url: URL,
      eta: '2026-12-17',
      orders: [{ description: '5 containers Lobo', group_name: 'Brazilian Drip', supplier: 'Sucafina' }],
    });
    expect(m.subject).toBe('Arriving tomorrow: 5 containers Lobo');
    expect(m.text).toContain('17 Dec 2026');
    expect(m.text).toContain('Brazilian Drip · Sucafina');
  });
});

describe('weekly email', () => {
  const ov: Overview = {
    week: '2026-12-06', end: '2026-12-12', inProgress: false,
    green: { tons: 55.4, source: 'typed', sheet: 55.4 }, plan: 55.8, attainment: 99.28, prevGreen: 42, change: 31.9, avg8: 41,
    roasted: 46.536, loss: 16, batches: 1108, rejectedKg: 0, rejectedBatches: 0,
    output: { tons: 47.0251, prev: 32 },
    trend: [],
    days: ['06', '07', '08', '09', '10', '11', '12'].map((d) => ({ date: `2026-12-${d}`, green: d === '11' ? 0 : 9000, roasted: 7560, off: d === '11' })),
    blends: [{ label: 'ESPRESSO GUJI', batches: 738, share: 0.666 }],
    products: [{ name: 'Espresso Ethiopia 1 kg', tons: 20, prev: 15 }],
    stock: [{ name: 'Brazilian Drip', kind: 'green', unit: 'kg', qty: 2220, doh: 2.1 }],
    b2b: null,
    samples: { received: 0, approved: 0, notApproved: 0, pending: 0 },
    orders: [],
    verdict: '55.4 t of green coffee roasted, 99% of the 55.8 t plan and 32% more than last week.',
    insights: [
      { tone: 'bad', text: 'Brazilian Drip (green) is down to 2.1 days on hand' },
      { tone: 'good', text: 'Highest weekly roast in 12 weeks' },
    ],
  };
  it('puts the answer in the subject and the verdict first', () => {
    const m = weeklyEmail(ov, URL);
    expect(m.subject).toBe('Roastery week 50: 55.4 t roasted, 99% of plan');
    expect(m.text.split('\n')[0]).toBe('Week 50, 6 – 12 Dec 2026');
    expect(m.text).toContain(ov.verdict);
  });
  it('shows the four figures, the days, what needs attention and the mix', () => {
    const m = weeklyEmail(ov, URL);
    expect(m.text).toContain('Green roasted: 55.4 t, 99% of the 55.8 t plan');
    expect(m.text).toContain('Roasted out: 46.5 t, 16.0% roast loss');
    expect(m.text).toContain('Batches: 1,108, none rejected');
    expect(m.text).toContain('Packed output: 47.0 t, 47% more than last week');
    expect(m.text).toContain('Fri 11: day off');
    expect(m.text).toContain('Needs attention\n- Brazilian Drip (green) is down to 2.1 days on hand');
    expect(m.text).toContain('Went well\n- Highest weekly roast in 12 weeks');
    expect(m.text).toContain('ESPRESSO GUJI: 738 batches (67%)');
    expect(m.html).toContain(`${URL}/d/roastery/weekly?week=2026-12-06`);
  });
  it('reads plainly when nothing was roasted', () => {
    const m = weeklyEmail({ ...ov, green: { tons: null, source: null, sheet: null }, plan: null, attainment: null, change: null, roasted: null, loss: null, batches: 0, verdict: 'No roasting recorded for this week yet.', insights: [] }, URL);
    expect(m.subject).toBe('Roastery week 50: no roasting recorded');
    expect(m.text).toContain('Green roasted: —');
  });
});

describe('test emails', () => {
  it('a plain test says email works and carries no password', () => {
    const m = testEmail({ name: 'Shuja', url: URL });
    expect(m.subject).toBe('Test: HM Operations email is working');
    expect(m.text).toContain('Shuja');
    expect(m.html).toContain(URL);
  });
  it('marks a real email as a test in the subject and body', () => {
    const m = asTest(orderReminderEmail({ eta: '2026-12-16', url: URL, orders: [{ description: 'Brazil', group_name: null, supplier: 'X' }] }));
    expect(m.subject).toBe('Test: Arriving tomorrow: Brazil');
    expect(m.html).toContain('This is a test');
    expect(m.text.startsWith('This is a test')).toBe(true);
  });
});
