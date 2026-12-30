import { describe, expect, it } from 'vitest';
import { evaluate, newMonth, type SheetData } from './sheet';
import { batchSizeChanges, batchSizes, dripChanges, hasShifts, readLayout, setShift, sheetDayFigures, shiftAt, shiftInput, showNum, valueOf } from './roast-sheet';

// A small sheet shaped like the PRODUCTION UPDATES months.
const sheet: SheetData = {
  cells: {
    B1: { v: 'DAILY ROASTED  BATCHES DETAILS    DECEMBER  2026' },
    B3: { v: 'DATE' }, C3: { v: 'ESPRESSO \nP25' }, D3: { v: 'Drip\n Ethiopia' }, E3: { v: 'REJECTION' }, F3: { v: 'IN KG ROASTED' }, G3: { v: 'GREEN' }, H3: { v: 'NOTE' },
    B4: { d: '2026-12-01' }, C4: { v: 10 }, D4: { v: 2 }, E4: { v: 5 }, F4: { f: 'C4*16+D4*42' }, G4: { f: 'C4*20+D4*50+E4' }, H4: { v: 'NEW' },
    B5: { d: '2026-12-02' }, F5: { f: 'C5*16+D5*42' }, G5: { f: 'C5*20+D5*50+E5' },
    B6: { v: 'TOTAL BATCHES' }, C6: { f: 'SUM(C4:C5)' }, D6: { f: 'SUM(D4:D5)' }, E6: { f: 'SUM(E4:E5)' }, F6: { f: 'SUM(F4:F5)' }, G6: { f: 'SUM(G4:G5)' },
    B7: { v: 'TOTAL ROASTED' }, C7: { f: 'C6*16' }, D7: { f: 'D6*34' },
    B8: { v: '%' }, C8: { f: 'C7/F10*100' },
    B10: { v: 'TOTAL ' }, D10: { v: 'ALL ROASTED' }, F10: { f: 'F6' },
    H11: { f: 'F10/F12*100' },
    D12: { v: 'OVER ALL' }, F12: { f: 'G6' },
  },
  styles: [],
  merges: ['B10:C12'],
  cols: {},
  rows: {},
  maxRow: 12,
  maxCol: 8,
};

describe('readLayout', () => {
  const L = readLayout(sheet)!;
  it('finds the columns, days and totals table', () => {
    expect(L.cols.map((c) => [c.letter, c.label, c.kind])).toEqual([
      ['C', 'ESPRESSO P25', 'blend'],
      ['D', 'Drip Ethiopia', 'blend'],
      ['E', 'REJECTION', 'rejection'],
      ['F', 'IN KG ROASTED', 'roasted'],
      ['G', 'GREEN', 'green'],
      ['H', 'NOTE', 'note'],
    ]);
    expect(L.days).toEqual([{ row: 4, date: '2026-12-01' }, { row: 5, date: '2026-12-02' }]);
    expect(L.table.map((t) => t.label)).toEqual(['TOTAL BATCHES', 'TOTAL ROASTED', '%']);
  });
  it('labels the totals below by their text, and names an unlabelled share by what it divides', () => {
    expect(L.lines.map((l) => l.figures.map((f) => [f.cell, f.label, f.percent]))).toEqual([
      [['F10', 'ALL ROASTED', false]],
      [['H11', 'ALL ROASTED as % of OVER ALL', true]],
      [['F12', 'OVER ALL', false]],
    ]);
  });
  it('gives the values the sheet works out', () => {
    const v = evaluate(sheet.cells);
    expect(valueOf(sheet, v, 'F4')).toBe(244);
    expect(valueOf(sheet, v, 'G6')).toBe(305);
    expect(showNum(valueOf(sheet, v, 'H11'))).toBe('80');
    expect(showNum(valueOf(sheet, v, 'D7'))).toBe('68');
    expect(valueOf(sheet, v, 'H4')).toBe('NEW');
    expect(showNum(valueOf(sheet, v, 'C5'))).toBe('');
  });
  it('has no layout without dates', () => {
    expect(readLayout({ ...sheet, cells: { B1: { v: 'x' } } })).toBeNull();
  });
});

describe('batch sizes', () => {
  const L = readLayout(sheet)!;
  it('reads each blend\'s kg per batch from the day rows', () => {
    expect(batchSizes(sheet, L)).toEqual([
      { letter: 'C', label: 'ESPRESSO P25', green: 20, roasted: 16 },
      { letter: 'D', label: 'Drip Ethiopia', green: 50, roasted: 42 },
    ]);
  });
  it('falls back to the totals rows for a blend the day rows leave out', () => {
    const cells = { ...sheet.cells, F4: { f: 'C4*16' }, F5: { f: 'C5*16' } };
    expect(batchSizes({ ...sheet, cells }, L)[1]).toEqual({ letter: 'D', label: 'Drip Ethiopia', green: 50, roasted: 34 });
  });
  it('writes one size per blend into every day row and the totals', () => {
    const changes = batchSizeChanges(sheet, L, [
      { letter: 'C', green: 20, roasted: 16 },
      { letter: 'D', green: 48, roasted: 40 },
    ]);
    expect(changes).toEqual([
      { cell: 'F4', from: '=C4*16+D4*42', to: '=C4*16+D4*40' },
      { cell: 'G4', from: '=C4*20+D4*50+E4', to: '=C4*20+D4*48+E4' },
      { cell: 'F5', from: '=C5*16+D5*42', to: '=C5*16+D5*40' },
      { cell: 'G5', from: '=C5*20+D5*50+E5', to: '=C5*20+D5*48+E5' },
      { cell: 'D7', from: '=D6*34', to: '=D6*40' },
    ]);
    const after = { ...sheet, cells: { ...sheet.cells } };
    for (const c of changes) after.cells[c.cell] = { f: c.to.slice(1) };
    const v = evaluate(after.cells);
    expect(v.get('F4')).toBe(10 * 16 + 2 * 40);
    expect(v.get('G4')).toBe(10 * 20 + 2 * 48 + 5);
  });
});

describe('sheetDayFigures', () => {
  it("reads each day's green, roasted and rejected kg and the batches per blend", () => {
    expect(sheetDayFigures(sheet)).toEqual([
      { date: '2026-12-01', green: 305, roasted: 244, rejected: 5, batches: { 'ESPRESSO P25': 10, 'Drip Ethiopia': 2 } },
      { date: '2026-12-02', green: 0, roasted: 0, rejected: 0, batches: {} },
    ]);
  });
  it('gives nothing for a sheet without day rows', () => {
    expect(sheetDayFigures({ ...sheet, cells: { B1: { v: 'empty' } } })).toEqual([]);
  });
});

describe('shifts', () => {
  const copy = () => structuredClone(sheet);
  it('the day shift runs 05:00 to 17:00, and the night counts under the date it starts', () => {
    expect(shiftAt('2026-12-30T05:00')).toEqual({ date: '2026-12-30', shift: 'day' });
    expect(shiftAt('2026-12-30T16:59')).toEqual({ date: '2026-12-30', shift: 'day' });
    expect(shiftAt('2026-12-30T17:00')).toEqual({ date: '2026-12-30', shift: 'night' });
    expect(shiftAt('2027-01-01T04:59')).toEqual({ date: '2026-12-31', shift: 'night' });
  });
  it("adds both shifts into the day's own cell, so the sheet's formulas count them", () => {
    const d = copy();
    setShift(d, 'C5', 'day', '4');
    setShift(d, 'C5', 'night', '3');
    expect(d.cells.C5).toEqual({ v: 7 });
    expect([shiftInput(d, 'C5', 'day'), shiftInput(d, 'C5', 'night')]).toEqual(['4', '3']);
    expect(evaluate(d.cells).get('F5')).toBe(7 * 16);
  });
  it('takes figures entered before shifts as the day shift, so nothing is lost', () => {
    const d = copy();
    expect(hasShifts(d, 4)).toBe(false);
    expect([shiftInput(d, 'C4', 'day'), shiftInput(d, 'C4', 'night')]).toEqual(['10', '']);
    setShift(d, 'C4', 'night', '6');
    expect(d.cells.C4.v).toBe(16);
    expect(shiftInput(d, 'C4', 'day')).toBe('10');
    expect(hasShifts(d, 4)).toBe(true);
    expect(hasShifts(d, 5)).toBe(false);
  });
  it('keeps the cell style, and empties the cell when both shifts are emptied', () => {
    const d = copy();
    d.cells.C5 = { s: 2 };
    setShift(d, 'C5', 'night', '0.1');
    setShift(d, 'C5', 'day', '0.2');
    expect(d.cells.C5).toEqual({ s: 2, v: 0.3 });
    setShift(d, 'C5', 'night', '');
    setShift(d, 'C5', 'day', '');
    expect(d.cells.C5).toEqual({ s: 2 });
    expect(hasShifts(d, 5)).toBe(false);
  });
  it('writes both notes, each named by its shift', () => {
    const d = copy();
    setShift(d, 'H4', 'night', 'Late start');
    expect(d.cells.H4.v).toBe('Day: NEW. Night: Late start');
    setShift(d, 'H4', 'day', '');
    expect(d.cells.H4.v).toBe('Night: Late start');
  });
  it('refuses text for batches, and cells that are not typed in a day row', () => {
    expect(() => setShift(copy(), 'C5', 'day', 'abc')).toThrow('number');
    for (const cell of ['F5', 'C6', 'B5', 'C3']) expect(() => setShift(copy(), cell, 'day', '1')).toThrow('by shift');
  });
  it('a new month starts with no shift figures', () => {
    const d = copy();
    setShift(d, 'C5', 'day', '4');
    expect(newMonth(d, '2027-01').shifts).toBeUndefined();
  });
});

describe('bean names and drip totals', () => {
  it('a bean whose name says ROASTED is still a blend', () => {
    const d = structuredClone(sheet);
    d.cells.C3 = { v: 'ROASTED COFFEE ETHIOPIAN (DRIP)' };
    expect(readLayout(d)!.cols.map((c) => c.kind)).toEqual(['blend', 'blend', 'rejection', 'roasted', 'green', 'note']);
    expect(sheetDayFigures(d)[0].roasted).toBe(244);
  });
  it('counts a blend in both drip totals, once', () => {
    const d = structuredClone(sheet);
    Object.assign(d.cells, { B8: { v: 'TOTAL GREEN' }, C8: { f: 'C6*20' }, D8: { f: 'D6*50' }, B14: { v: 'TOTAL ROASTED DRIP' }, F14: { f: 'C7' }, B15: { v: 'TOTAL BRAZIL CONSUMPTION' }, F15: { f: 'C8' } });
    d.maxRow = 15;
    const changes = dripChanges(d, readLayout(d)!, 'D');
    expect(changes).toEqual([{ cell: 'F14', from: '=C7', to: '=C7+D7' }, { cell: 'F15', from: '=C8', to: '=C8+D8' }]);
    for (const c of changes) d.cells[c.cell] = { f: c.to.slice(1) };
    expect(dripChanges(d, readLayout(d)!, 'D')).toEqual([]);
  });
});
