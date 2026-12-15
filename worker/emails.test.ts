import { describe, expect, it } from 'vitest';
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
  const base = {
    url: URL,
    sunday: '2026-12-06',
    output_tons: 47.0251,
    weekly_tons: 55.4,
    planned_tons: 55.8,
    rejected_batches: 0,
    production_days: 6,
    days_off: 1,
    low: [{ name: 'Brazilian Drip', kind: 'green', doh: 2.2 }],
    orders: [{ description: '5 containers Lobo', eta: '2026-12-17' }],
  };
  it('summarises the week with its number and dates', () => {
    const m = weeklyEmail(base);
    expect(m.subject).toBe('Roastery Week 50 2026 (6 Dec - 12 Dec)');
    expect(m.text).toContain('Output from daily production: 47.0 t');
    expect(m.text).toContain('Utilisation: 99%');
    expect(m.text).toContain('Brazilian Drip (green): 2.2 days');
    expect(m.text).toContain('5 containers Lobo, 17 Dec 2026');
    expect(m.html).toContain(`${URL}/d/roastery/weekly`);
  });
  it('shows a dash when the weekly figures were not typed in', () => {
    const m = weeklyEmail({ ...base, weekly_tons: null, planned_tons: null, rejected_batches: null, low: [], orders: [] });
    expect(m.text).toContain('Utilisation: —');
    expect(m.text).toContain('Every stock group is at 7 days or more');
    expect(m.text).toContain('No green bean orders due this week');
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
