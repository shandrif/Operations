import { describe, expect, it } from 'vitest';
import { cleanAlert, whAlertKey } from './wh-alert';
import { warehouseAlertEmail } from './emails';

const URL = 'https://ops.hmreport.com';
const so = { code: 'PK01010001', name: 'Test cup', unit: 'PCS', stock: 100, cover: 9.5, min: 14, near: true, priority: 'P2', status: 'Near stockout' };
const p1 = { code: 'RM01010008', name: 'Green beans', unit: 'Kilogram', stock: 0, cover: null, min: null, near: false, priority: 'P1', status: 'Overstock' };

describe('cleanAlert', () => {
  it('keeps a dated list of near-stockout and high-priority items', () => {
    const a = cleanAlert({ date: '2026-12-20', items: [so, p1] });
    expect(a.date).toBe('2026-12-20');
    expect(a.items.map((i) => i.code)).toEqual(['PK01010001', 'RM01010008']);
    expect(a.items[1].status).toBe('Overstock');
  });
  it('refuses a bad date or a list that is not one', () => {
    expect(() => cleanAlert({ date: '20 Dec', items: [] })).toThrow();
    expect(() => cleanAlert({ date: '2026-12-20', items: 'x' })).toThrow();
  });
  it('drops items with no code and trims long text', () => {
    const a = cleanAlert({ date: '2026-12-20', items: [{ name: 'no code' }, { ...so, name: 'x'.repeat(500) }] });
    expect(a.items).toHaveLength(1);
    expect(a.items[0].name.length).toBeLessThanOrEqual(200);
  });
});

describe('whAlertKey', () => {
  it('is the same for the same report and items in any order, and changes when the list changes', async () => {
    const k = await whAlertKey('2026-12-20', [so, p1].map((x) => cleanAlert({ date: '2026-12-20', items: [x] }).items[0]));
    const k2 = await whAlertKey('2026-12-20', [p1, so].map((x) => cleanAlert({ date: '2026-12-20', items: [x] }).items[0]));
    const k3 = await whAlertKey('2026-12-20', [so].map((x) => cleanAlert({ date: '2026-12-20', items: [x] }).items[0]));
    expect(k).toBe(k2);
    expect(k).not.toBe(k3);
    expect(k.startsWith('wh:2026-12-20:')).toBe(true);
  });
});

describe('warehouseAlertEmail', () => {
  it('lists high-priority items first, then the other items near stockout', () => {
    const { items } = cleanAlert({ date: '2026-12-20', items: [so, p1] });
    const m = warehouseAlertEmail({ date: '2026-12-20', url: URL, items });
    expect(m.subject).toBe('Warehouse: 1 high priority, 1 near stockout');
    expect(m.text.indexOf('High priority')).toBeLessThan(m.text.indexOf('Near stockout\n'));
    expect(m.text).toContain('Green beans (RM01010008): Overstock, 0 Kilogram');
    expect(m.text).toContain('Test cup (PK01010001): Near stockout, 100 PCS, cover 9.5 days (minimum 14)');
    expect(m.html).toContain(`${URL}/d/inventory`);
  });
  it('escapes item names in the html', () => {
    const { items } = cleanAlert({ date: '2026-12-20', items: [{ ...so, name: '<b>cup</b>' }] });
    expect(warehouseAlertEmail({ date: '2026-12-20', url: URL, items }).html).toContain('&lt;b&gt;cup');
  });
});
