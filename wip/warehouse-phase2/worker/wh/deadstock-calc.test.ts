import { describe, expect, it } from 'vitest';
import { actionTotals, bucketCheck, lineValue, monthSummary, prevMonth, reconciliation, type ActionLine, type DeadStockMonth } from './deadstock-calc';

// Real figures from the Warehouse workbook's 'Dead Stock' sheet, December 2026.
const dec: DeadStockMonth = {
  month: '2026-12',
  total_value: 3842448.9255,
  value_at_risk: 2527947.1655,
  write_off: 2281986.1655,
  stock_lines: 58,
  pallets: 484.533733333333,
  pallets_freed: 367.85340733933,
  pending_disposal: null,
  written_off_done: 931506,
  note: '',
};

const line = (group: ActionLine['group'], qty: number, unit_price: number): ActionLine => ({ group, qty, unit_price, status: 'pending' });
const lines: ActionLine[] = [
  line('return_sell', 13440, 28),
  line('return_sell', 18150, 21.6),
  line('return_sell', 4210, 36),
  line('return_sell', 4830, 22.5),
  line('return_sell', 146, 40),
  line('return_sell', 96, 9.16),
  line('return_sell', 0, 0),
  line('transfer', 40000, 7),
  line('transfer', 640, 36),
  line('transfer', 1350, 36),
  line('internal', 27000, 1.1),
  line('internal', 13200, 0.93),
  line('internal', 8000, 0.13),
  line('internal', 3380, 0.18),
  line('internal', 400, 0.235),
  line('expected', 2240, 44),
  line('expected', 920, 13.5),
  line('expected', 30000, 0.155),
  line('expected', 30000, 0.18),
  line('expected', 20000, 0.13),
];

describe('monthSummary', () => {
  it('copies the headline cards and KPI block', () => {
    const s = monthSummary(dec);
    expect(s.recoverable).toBeCloseTo(1560462.76, 6); // O30 = O27 - O29
    expect(s.at_risk_pct).toBeCloseTo(0.6579, 4); // F5 = O28/O27, shown as 66%
    expect(s.recoverable_pct).toBeCloseTo(0.4061, 4); // J5 = O30/O27, 41%
    expect(s.write_off_pct).toBeCloseTo(0.5939, 4); // N5 = O29/O27, 59%
    expect(s.space_freed_pct).toBeCloseTo(0.7591905001302908, 12); // O34 = O33/O32
  });

  it('gives an empty figure, not 0, when an input is missing or the total is 0', () => {
    const s = monthSummary({ ...dec, write_off: null, total_value: 0, pallets: 0 });
    expect(s.recoverable).toBeNull();
    expect(s.at_risk_pct).toBeNull();
    expect(s.space_freed_pct).toBeNull();
  });
});

describe('lineValue and actionTotals', () => {
  it('values a line at qty × unit price (J41 = H41*I41)', () => {
    expect(lineValue(lines[0])).toBe(376320);
    expect(lineValue(lines[5])).toBeCloseTo(879.36, 9);
  });

  it('copies the group subtotals and the total recoverable row', () => {
    const t = actionTotals(lines);
    const g = Object.fromEntries(t.groups.map((x) => [x.group, x]));
    expect(g.return_sell.qty).toBe(40872); // H40
    expect(g.return_sell.value).toBeCloseTo(1035314.36, 6); // J40
    expect(g.transfer.qty).toBe(41990); // H48
    expect(g.transfer.value).toBeCloseTo(351640, 6); // J48
    expect(g.internal.qty).toBe(51980); // H52
    expect(g.internal.value).toBeCloseTo(43718.4, 6); // J52
    expect(g.expected.qty).toBe(83160); // H58
    expect(g.expected.value).toBeCloseTo(123630, 6); // J58
    expect(t.qty).toBe(218002); // H64
    expect(t.value).toBeCloseTo(1554302.76, 6); // J64
    expect(g.return_sell.lines).toBe(7);
  });

  it('keeps every group in order, empty ones at 0', () => {
    const t = actionTotals([]);
    expect(t.groups.map((g) => g.group)).toEqual(['return_sell', 'transfer', 'internal', 'expected']);
    expect(t.value).toBe(0);
  });

  it('totals the value by status', () => {
    const t = actionTotals([{ ...lines[0], status: 'done' }, { ...lines[1], status: 'written_off' }, lines[2]]);
    expect(t.by_status.done).toBe(376320);
    expect(t.by_status.written_off).toBeCloseTo(392040, 6);
    expect(t.by_status.pending).toBe(151560);
  });
});

describe('reconciliation', () => {
  it('copies the check cell J65 = ROUND(J64 - O30, 0)', () => {
    expect(reconciliation(1554302.76, monthSummary(dec).recoverable)).toBe(-6160);
    expect(reconciliation(1560462.76, 1560462.76)).toBe(0);
    expect(reconciliation(100, null)).toBeNull();
  });
});

describe('bucketCheck', () => {
  it('adds up the buckets and compares them with value at risk', () => {
    const b = bucketCheck([{ value: 21820 }, { value: 412104 }, { value: 20520 }, { value: 151560 }, { value: 52425 }], dec.value_at_risk);
    expect(b.total).toBe(658429);
    expect(b.gap).toBe(Math.round(658429 - 2527947.1655));
  });

  it('has no gap without value at risk or buckets', () => {
    expect(bucketCheck([], 100).gap).toBeNull();
    expect(bucketCheck([{ value: 5 }], null).gap).toBeNull();
  });
});

describe('prevMonth', () => {
  it('steps back a month across the year', () => {
    expect(prevMonth('2026-01')).toBe('2025-12');
    expect(prevMonth('2026-12')).toBe('2026-11');
  });
});
