// The vendored artifact engine runs headless on made-up data: it computes cover and status, and its saves reach the
// app's store with the artifact's document paths.
import { describe, expect, it } from 'vitest';
import { startEngine } from '../src/departments/inventory/engine/run';
import { alertItems } from '../src/departments/inventory/engine/alerts';

const wk = (n: number) => [Array(16).fill(n), Array(16).fill(0), Array(16).fill(0)];
// An item is active when it moved in the last 30 days (li: last issue).
const line = (w: string, i: string, n: string, st: number, rate: number) => ({ w, i, n, u: 'PCS', cat: i.slice(0, 2), st, rate, q28: rate * 28, p84: rate * 84, rat: 1, dsm: 1, f: '2026-01-01', li: '2026-10-25', dest: [['br', 1]], wk: wk(rate * 7) });
const DATA = {
  snap: '2026-10-26',
  whs: ['Main WH', 'Jeddah WH'],
  q: {},
  dests: {},
  L: [line('Main WH', 'PK01010001', 'Test cup', 100, 10), line('Main WH', 'PK01010002', 'Test lid', 100000, 10)],
  N: [],
  cap: { label: '', rows: [] },
  lines_total: 2,
  full: true,
  src: {},
  sup: {},
  sorg: {},
  REQ: [],
  TYP: {},
  NM: [],
  POQ: {},
  UP0: { oh: null, po: null, tx: {}, date: null },
  AG: {},
};

describe('inventory engine', () => {
  it('computes cover and status from the model', async () => {
    const { engine: E, ready } = startEngine({ DATA, docs: [], store: { put: async () => {}, del: async () => {} } });
    await ready;
    const cup = E.IT.PK01010001;
    const lid = E.IT.PK01010002;
    expect(cup.cov).toBeCloseTo(10);
    expect(E.stOf(cup)).toBe('so');
    expect(E.stOf(lid)).toBe('ov');
  });

  it('saves through the store with the artifact paths', async () => {
    const saved: string[] = [];
    const { engine: E, ready } = startEngine({ DATA, docs: [], store: { put: async (c, i) => void saved.push(`${c}/${i}`), del: async () => {} } });
    await ready;
    await E.put('cfg/thr', { cmin: 30, cmax: 120 });
    expect(saved).toEqual(['cfg/thr']);
  });

  it('lists near-stockout and high-priority items for the alert email', async () => {
    const { engine: E, ready } = startEngine({ DATA, docs: [], store: { put: async () => {}, del: async () => {} } });
    await ready;
    const a = alertItems(E);
    const cup = a.find((x) => x.code === 'PK01010001');
    expect(cup).toMatchObject({ name: 'Test cup', unit: 'PCS', stock: 100, near: true });
    expect(cup!.cover).toBeCloseTo(10);
    expect(a.find((x) => x.code === 'PK01010002')).toBeUndefined(); // overstock, not high priority
  });
});
