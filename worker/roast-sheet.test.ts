import { describe, expect, it } from 'vitest';
import { evaluate, type SheetData } from './sheet';
import { batchSizeChanges, batchSizes, readLayout, sheetDayFigures, showNum, valueOf } from './roast-sheet';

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
