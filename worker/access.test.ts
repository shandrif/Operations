import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanSections, SECTIONS, staffMay } from './access';

const storekeeper = ['production', 'packaging', 'pack-stock', 'stock', 'maturing', 'weekly'];
const beans = ['orders', 'samples'];

describe('staffMay', () => {
  it('lets staff read and change their own tabs', () => {
    expect(staffMay(storekeeper, 'PUT', '/api/roastery/production/2026-12-24')).toBe(true);
    expect(staffMay(storekeeper, 'PUT', '/api/roastery/stock')).toBe(true);
    expect(staffMay(storekeeper, 'GET', '/api/roastery/weeks/2026-12-20/report')).toBe(true);
    expect(staffMay(['batches', 'gas'], 'PATCH', '/api/roastery/gas-tanks/1')).toBe(true);
    expect(staffMay(['maintenance'], 'POST', '/api/roastery/downtime')).toBe(true);
  });
  it('refuses every other tab, reading included', () => {
    expect(staffMay(storekeeper, 'GET', '/api/roastery/gas')).toBe(false);
    expect(staffMay(beans, 'GET', '/api/roastery/production')).toBe(false);
    expect(staffMay(['maintenance'], 'GET', '/api/roastery/roast-sheets')).toBe(false);
  });
  it('lets a tab read, but not change, the data it borrows from another', () => {
    expect(staffMay(storekeeper, 'GET', '/api/roastery/products')).toBe(true);
    expect(staffMay(storekeeper, 'PATCH', '/api/roastery/products/3')).toBe(false);
    expect(staffMay(beans, 'GET', '/api/roastery/stock')).toBe(true);
    expect(staffMay(beans, 'PUT', '/api/roastery/stock')).toBe(false);
  });
  it('keeps the dashboard and unknown routes closed', () => {
    expect(staffMay(SECTIONS, 'GET', '/api/roastery/summary')).toBe(false);
    expect(staffMay(SECTIONS, 'GET', '/api/roastery/something-new')).toBe(false);
    expect(staffMay(SECTIONS, 'GET', '/api/roastery/constructor')).toBe(false);
  });
  it('has a rule for every roastery route', () => {
    const src = readFileSync(new URL('./roastery.ts', import.meta.url), 'utf8');
    const routes = [...src.matchAll(/^r\.(?:get|post|put|patch|delete)\('(\/[^/']+)/gm)].map((m) => m[1]);
    expect(routes.length).toBeGreaterThan(40);
    for (const path of routes) if (path !== '/summary') expect(staffMay(SECTIONS, 'POST', `/api/roastery${path}`) || path === '/maturing', path).toBe(true);
  });
});

describe('cleanSections', () => {
  it('keeps known tabs once, in tab order', () => {
    expect(cleanSections(['gas', 'batches', 'gas'])).toEqual(['batches', 'gas']);
  });
  it('refuses unknown tabs and an empty list', () => {
    expect(cleanSections(['gas', 'dashboard'])).toBeNull();
    expect(cleanSections([])).toBeNull();
    expect(cleanSections('gas')).toBeNull();
  });
});
