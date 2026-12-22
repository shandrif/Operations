import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { drawSummary, trendSvg, weekTitle } from '../src/weekly-report';
import type { Overview } from './week-overview';

const o: Overview = {
  week: '2026-12-13', end: '2026-12-19', inProgress: false,
  green: { tons: 54.85, source: 'sheet', sheet: 54.85 }, plan: null, attainment: null, prevGreen: 55.4, change: -1, avg8: 45.1,
  roasted: 45.108, loss: 17.8, batches: 1097, rejectedKg: 0, rejectedBatches: null,
  output: { tons: 24.5, prev: 47 },
  trend: [{ week: '2026-12-06', green: 55.4, plan: 55.8 }, { week: '2026-12-13', green: 54.85, plan: null }],
  days: [{ date: '2026-12-13', green: 9600, roasted: 8000, off: false }, { date: '2026-12-18', green: 0, roasted: 0, off: true }],
  blends: [{ label: 'ESPRESSO GUJI', batches: 428, share: 0.39 }],
  products: [{ name: 'Drip Blend', tons: 15.1, prev: 0 }],
  stock: [{ name: 'Brazilian Drip', kind: 'green', unit: 'kg', qty: 3870, doh: 2.2 }],
  b2b: { month: '2026-12', pct: 73, elapsed: 0.61, items: [] },
  samples: { received: 0, approved: 0, notApproved: 0, pending: 0 },
  orders: [],
  verdict: '54.9 t of green coffee roasted, 1% less than last week.',
  insights: [{ tone: 'bad', text: 'Brazilian Drip (green) is down to 2.2 days on hand' }],
};
const wh = {
  asOf: '2026-12-21',
  tiles: [{ label: 'Stockout risk', value: 193, unit: 'items', detail: 'Cover below the minimum days', bad: true }, { label: 'High priority', value: 36, unit: 'items', detail: 'P1 items with no decision yet', bad: true }],
  priority: [{ code: 'RM01010010', name: 'Ethiopian Green Beans', unit: 'KG', stock: 0, cover: 0, min: 45, near: true, priority: 'P1', status: 'Stockout risk' }],
  notes: [{ tone: 'bad' as const, text: '36 high-priority items need a decision' }],
};

function texts(ws: ExcelJS.Worksheet) {
  const out: string[] = [];
  ws.eachRow((row) => row.eachCell((c) => {
    const v = c.value as any;
    if (v?.richText) out.push(v.richText.map((t: any) => t.text).join(''));
    else if (v != null) out.push(String(v));
  }));
  return out;
}

describe('weekly report summary sheet', () => {
  it('names the week with its dates', () => {
    expect(weekTitle('2026-12-13')).toBe('Week 51 2026 · 13 – 19 Dec 2026');
    expect(weekTitle('2026-11-29')).toBe('Week 49 2026 · 29 Nov – 5 Dec 2026');
  });

  it('leads with each department in one line, then the figures, attention list and definitions', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Weekly summary');
    drawSummary(ws, wb, { week: '2026-12-13', roastery: o, warehouse: wh, chart: null });
    const t = texts(ws);
    expect(t).toContain('Roastery: 54.9 t of green coffee roasted, 1% less than last week.');
    expect(t).toContain('Warehouse: 36 high-priority items need a decision and 193 are below minimum cover (On Hand report of 21 Dec).');
    expect(t).toContain('Green coffee roasted');
    expect(t).toContain('●  Brazilian Drip (green) is down to 2.2 days on hand');
    expect(t).toContain('●  36 high-priority items need a decision');
    expect(t).toContain('Ethiopian Green Beans');
    expect(t).toContain('How to read this report');
  });

  it('works with the Roastery alone, as in its own week export', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Weekly summary');
    drawSummary(ws, wb, { week: '2026-12-13', roastery: o, warehouse: null, chart: null });
    const t = texts(ws);
    expect(t.some((x) => x.startsWith('Warehouse'))).toBe(false);
    expect(t).toContain('Roastery · prepared ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ' from HM Operations · weeks run Sunday to Saturday');
  });

  it('draws this week in the accent and the plan as a mark', () => {
    const svg = trendSvg(o);
    expect(svg).toContain('fill="#2b8a74"');
    expect(svg).toContain('>W51<');
    expect(svg).toContain('>54.9<');
  });
});
