import { describe, expect, it } from 'vitest';
import { colName, colNum, dateSerial, display, evaluate, FormulaError, newMonth, parseFormula, readInput, tabName, type SheetData } from './sheet';

describe('addresses', () => {
  it('converts column letters both ways', () => {
    expect([colNum('A'), colNum('Z'), colNum('AA'), colNum('AZ')]).toEqual([1, 26, 27, 52]);
    expect([colName(1), colName(26), colName(27), colName(52)]).toEqual(['A', 'Z', 'AA', 'AZ']);
  });
});

describe('evaluate', () => {
  it('works out the sheet daily formula with precedence', () => {
    const v = evaluate({ C4: { v: 10 }, D4: { v: 2 }, U4: { v: 5 }, V4: { f: 'C4*16+D4*42+U4' }, W4: { f: '-C4+2*3-(1+1)/4' } });
    expect(v.get('V4')).toBe(10 * 16 + 2 * 42 + 5);
    expect(v.get('W4')).toBe(-10 + 6 - 0.5);
  });
  it('treats empty cells as 0 and SUM skips text and empties', () => {
    const v = evaluate({ C4: { v: 3 }, C5: { v: 'n/a' }, C7: { v: 4 }, C35: { f: 'SUM(C4:C34)' }, D1: { f: 'Z9*2' }, D2: { f: 'SUM(C4,C5,1+1)' } });
    expect(v.get('C35')).toBe(7);
    expect(v.get('D1')).toBe(0);
    expect(v.get('D2')).toBe(5);
  });
  it('chains formulas and divides like Excel', () => {
    const v = evaluate({ U35: { f: 'SUM(U4:U5)' }, U4: { v: 1 }, U5: { v: 3 }, U47: { f: 'U35*2' }, C38: { f: 'U35/U47*100' }, E1: { f: 'U4/Z1' } });
    expect(v.get('C38')).toBe(50);
    expect(v.get('E1')).toEqual({ err: '#DIV/0!' });
  });
  it('gives #VALUE! for text in arithmetic and a plain reference shows the text', () => {
    const v = evaluate({ A1: { v: 'NEW' }, B1: { f: 'A1+1' }, C1: { f: 'A1' }, D1: { f: 'B1*2' }, E1: { v: ' 7 ' }, F1: { f: 'E1+1' } });
    expect(v.get('B1')).toEqual({ err: '#VALUE!' });
    expect(v.get('C1')).toBe('NEW');
    expect(v.get('D1')).toEqual({ err: '#VALUE!' });
    expect(v.get('F1')).toBe(8);
  });
  it('flags loops and broken formulas instead of hanging', () => {
    const v = evaluate({ A1: { f: 'B1+1' }, B1: { f: 'A1+1' }, C1: { f: '1+' } });
    expect(v.get('A1')).toEqual({ err: '#CYCLE!' });
    expect(v.get('C1')).toEqual({ err: '#NAME?' });
  });
  it('turns dates into Excel day numbers', () => {
    expect(dateSerial('2026-12-01')).toBe(46357);
    expect(evaluate({ B4: { d: '2026-12-01' }, C1: { f: 'B4+0' } }).get('C1')).toBe(46357);
  });
});

describe('parseFormula', () => {
  it('refuses what the sheet cannot do', () => {
    expect(() => parseFormula('C4:C5')).toThrow(FormulaError);
    expect(() => parseFormula('AVERAGE(C4)')).toThrow(FormulaError);
    expect(() => parseFormula('SUM(C4')).toThrow(FormulaError);
    expect(() => parseFormula('')).toThrow(FormulaError);
  });
  it('accepts $ and lower case', () => {
    expect(evaluate({ A1: { v: 2 }, B1: { f: 'sum($a$1:a1)*3' } }).get('B1')).toBe(6);
  });
});

describe('readInput', () => {
  it('refuses formulas that reach outside the sheet', () => {
    expect(() => readInput('=SUM(A1:ZZZ999999)', false)).toThrow(FormulaError);
    expect(() => readInput('=A1+B201', false)).toThrow(FormulaError);
    expect(readInput('=SUM(C4:BH200)', false)).toEqual({ f: 'SUM(C4:BH200)' });
  });
  it('reads numbers, formulas, text and dates', () => {
    expect(readInput(' 12 ', false)).toEqual({ v: 12 });
    expect(readInput('=C4*16', false)).toEqual({ f: 'C4*16' });
    expect(readInput('new', false)).toEqual({ v: 'new' });
    expect(readInput('', false)).toBeNull();
    expect(readInput('20-Dec-26', true)).toEqual({ d: '2026-12-20' });
    expect(readInput('2026-02-30', true)).toEqual({ v: '2026-02-30' });
    expect(() => readInput('=C4*', false)).toThrow(FormulaError);
  });
});

describe('display', () => {
  it('formats like the sheet', () => {
    expect(display(46357, 'd-mmm-yy', 17)).toBe('1-Dec-26');
    expect(display(83.33026255181943, 'General', 8.43)).toBe('83.33026');
    expect(display(83.33026255181943, 'General', 20)).toBe('83.33026255');
    expect(display(108546, 'General', 8)).toBe('108546');
    expect(display(12.5, '0.00', 8)).toBe('12.50');
    expect(display({ err: '#DIV/0!' }, 'General', 8)).toBe('#DIV/0!');
  });
});

describe('newMonth', () => {
  it('copies the last sheet with the day rows emptied and dates moved on', () => {
    const prev: SheetData = {
      cells: {
        B1: { v: 'DAILY ROASTED  BATCHES DETAILS    OCTOBER  2026  ', s: 0 },
        B4: { d: '2026-12-01', s: 1 }, C4: { v: 0, s: 2 }, D4: { v: 184 }, V4: { f: 'C4*16+D4*42' }, X4: { v: 'NEW' },
        B5: { d: '2026-12-02', s: 1 }, B6: { d: '2026-12-03', s: 1 },
        B7: { s: 1 },
        B8: { v: 'TOTAL BATCHES' }, C8: { f: 'SUM(C4:C7)' }, G8: { v: 2 },
      },
      styles: [{}, { fmt: 'd-mmm-yy' }, {}],
      merges: [],
      cols: {},
      rows: {},
      maxRow: 8,
      maxCol: 24,
    };
    const out = newMonth(prev, '2027-02');
    expect(out.cells.B1.v).toBe('DAILY ROASTED  BATCHES DETAILS    FEBRUARY  2027  ');
    expect([out.cells.B4.d, out.cells.B5.d, out.cells.B6.d, out.cells.B7.d]).toEqual(['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04']);
    expect(out.cells.C4).toEqual({ s: 2 });
    expect(out.cells.D4).toBeUndefined();
    expect(out.cells.X4).toBeUndefined();
    expect(out.cells.V4.f).toBe('C4*16+D4*42');
    expect(out.cells.C8.f).toBe('SUM(C4:C7)');
    expect(out.cells.G8.v).toBe(2);
    expect(tabName('2027-01')).toBe('Jan 27');
  });
});
