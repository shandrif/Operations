import { describe, expect, it } from 'vitest';
import { autoFood, buildLines, mugReport, mugSet, subClass, whOf, type OnhandRow } from './inventory-calc';

describe('whOf', () => {
  it('matches Oracle organisation names to the 9 warehouses', () => {
    expect(whOf('Main WH')).toBe('Main WH');
    expect(whOf('Main WH-2')).toBe('Main WH-2');
    expect(whOf('Production Main Warehouse')).toBe('Production Main WH');
    expect(whOf('AL Khobar WH')).toBe('Alkhobar WH');
    expect(whOf('Qassim Warehouse')).toBe('Al-Qassim WH');
    expect(whOf('Madinah WH')).toBe('Madina WH');
    expect(whOf('Khamis Mushait')).toBe('Khamis Mushait WH');
  });
  it('gives null for anything else', () => {
    expect(whOf('Store Org-Abha')).toBeNull();
    expect(whOf('')).toBeNull();
  });
});

describe('autoFood', () => {
  it('follows the category and name rules', () => {
    expect(autoFood('PK01020045', 'Box')).toBe(false);
    expect(autoFood('RM01030008', 'OAT MILK LITER')).toBe(true);
    expect(autoFood('FG04010017', 'Hot Mug - Black')).toBe(false);
    expect(autoFood('FG01010014', 'Coffee beans 1kg')).toBe(true);
    expect(autoFood('CN01010001', 'STEVIANA SUGAR STICK')).toBe(true);
    expect(autoFood('CN01010036', 'SPAN ROLL')).toBe(false);
  });
});

describe('subClass', () => {
  const plain = { name: 'SPAN ROLL', mug: false };
  it('counts main and receiving as usable, Stage as excluded', () => {
    expect(subClass('Main WH', '', 'CN01010036', plain)).toBe('main');
    expect(subClass('Main WH', 'SW10111', 'CN01010036', plain)).toBe('main');
    expect(subClass('Main WH', 'SW10112', 'CN01010036', plain)).toBe('main');
    expect(subClass('Main WH', 'STAGE', 'CN01010036', plain)).toBe('stg');
    expect(subClass('Tabuk WH', 'SW40113', 'CN01010036', plain)).toBe('main');
  });
  it('splits defective subinventories into expired (food) and defective (other)', () => {
    expect(subClass('Main WH', 'SW10113', 'CN01010036', plain)).toBe('def');
    expect(subClass('Main WH', 'SW10113', 'CN01010001', { name: 'STEVIANA SUGAR STICK', mug: false })).toBe('exp');
    expect(subClass('Tabuk WH', 'SW40111', 'RM01030008', { name: 'OAT MILK', mug: false })).toBe('exp');
    expect(subClass('Main WH', 'SW10113', 'CN01020004', { name: 'Cleaner', mug: false })).toBe('exp'); // dated cleaner
    expect(subClass('Main WH', 'SW10113', 'FG04010017', { name: 'Coffee', mug: true })).toBe('def'); // mugs never expire
  });
  it('treats unknown codes by their last digit', () => {
    expect(subClass('Main WH', 'SW10192', 'CN01010036', plain)).toBe('main');
    expect(subClass('Main WH', 'SW10193', 'RM01030008', { name: 'OAT MILK', mug: false })).toBe('exp');
    expect(subClass('Main WH', 'SW10199', 'CN01010036', plain)).toBe('slow');
  });
});

const oh = (w: string, i: string, subs: Record<string, number>, desc = i, uom = 'PCS'): OnhandRow => ({ w, i, desc, uom, subs });

describe('buildLines', () => {
  const base = [
    { w: 'Main WH', i: 'CN1', n: 'Cup', u: 'PCS' },
    { w: 'Jeddah WH', i: 'CN1', n: 'Cup', u: 'PCS' },
  ];
  it('takes usable stock and the other classes from the on-hand upload', () => {
    const L = buildLines({ base, excluded: [], moves: [], onhand: [oh('Main WH', 'CN1', { SW10111: 10, SW10112: 5, SW10113: 2, STAGE: 4 })] });
    const m = L.find((l) => l.w === 'Main WH')!;
    expect(m.st).toBe(15);
    expect(m.nu).toEqual({ def: 2, stg: 4 });
    expect(m.subs).toEqual({ SW10111: 10, SW10112: 5, SW10113: 2, STAGE: 4 });
    // A snapshot line missing from the upload has no stock now.
    expect(L.find((l) => l.w === 'Jeddah WH')!.st).toBe(0);
  });
  it('adds an on-hand line for a known item unless it is on the excluded list', () => {
    const L = buildLines({
      base,
      excluded: ['Tabuk WH|CN1'],
      moves: [],
      onhand: [oh('Madina WH', 'CN1', { SW20411: 3 }), oh('Tabuk WH', 'CN1', { SW40113: 7 }), oh('Main WH', 'NEW', { SW10111: 9 })],
    });
    expect(L.find((l) => l.w === 'Madina WH')!.st).toBe(3);
    expect(L.find((l) => l.w === 'Madina WH')!.n).toBe('Cup'); // the known item's name
    expect(L.some((l) => l.w === 'Tabuk WH')).toBe(false);
    expect(L.some((l) => l.i === 'NEW')).toBe(false);
  });
  it('adds lines that moved in an uploaded day, even new or excluded ones', () => {
    const L = buildLines({
      base,
      excluded: ['Tabuk WH|CN1'],
      moves: [
        { w: 'Main WH', i: 'NEW', name: 'New thing', uom: 'BOX' },
        { w: 'Tabuk WH', i: 'CN1', name: 'Cup', uom: 'PCS' },
      ],
      onhand: [oh('Main WH', 'NEW', { SW10111: 9 }, 'New thing (Oracle)'), oh('Tabuk WH', 'CN1', { SW40113: 7 })],
    });
    const n = L.find((l) => l.i === 'NEW')!;
    expect(n).toMatchObject({ w: 'Main WH', n: 'New thing', u: 'BOX', st: 9 });
    expect(L.find((l) => l.w === 'Tabuk WH')!.st).toBe(7);
  });
  it('keeps the snapshot as it was when nothing is uploaded', () => {
    const L = buildLines({ base, excluded: [], moves: [], onhand: null });
    expect(L).toHaveLength(2);
  });
});

describe('mugs', () => {
  it('knows catalogue mugs and any item named mug, but not PK stickers in the report', () => {
    const S = mugSet([
      ['FG04010999', 'Lime Mug'],
      ['PK01020063', 'MUG Sticker Black'],
      ['CN1', 'Cup'],
    ]);
    expect(S.has('FG04010017')).toBe(true); // catalogue
    expect(S.has('FG04010999')).toBe(true);
    expect(S.has('PK01020063')).toBe(true);
    expect(S.has('CN1')).toBe(false);
  });
  it('builds the report by group and region, Riyadh being three warehouses', () => {
    const lines = buildLines({
      base: [
        { w: 'Main WH', i: 'FG04010017', n: 'Hot Mug - Black', u: 'PCS' },
        { w: 'Main WH-2', i: 'FG04010017', n: 'Hot Mug - Black', u: 'PCS' },
        { w: 'Jeddah WH', i: 'FG04010017', n: 'Hot Mug - Black', u: 'PCS' },
        { w: 'Main WH', i: 'FG04010999', n: 'Lime Mug', u: 'PCS' },
        { w: 'Main WH', i: 'PK01020063', n: 'MUG Sticker Black', u: 'PCS' },
        { w: 'Main WH', i: 'FG04010023', n: 'Hot Mug variant', u: 'PCS' },
      ],
      excluded: [],
      moves: [],
      onhand: [
        oh('Main WH', 'FG04010017', { SW10111: 100, SW10113: 5 }),
        oh('Main WH-2', 'FG04010017', { SW10114: 20 }),
        oh('Jeddah WH', 'FG04010017', { SW20111: 7 }),
        oh('Main WH', 'FG04010999', { SW10111: 3 }),
        oh('Main WH', 'PK01020063', { SW10111: 50 }),
        oh('Main WH', 'FG04010023', { SW10111: 8 }),
      ],
    });
    const R = mugReport(lines, mugSet(lines.map((l) => [l.i, l.n])));
    const hot = R.groups.find((g) => g.key === 'hot')!;
    const black = hot.rows.find((r) => r.i === 'FG04010017')!;
    expect(black).toMatchObject({ name: 'Hot mug black', sys: 'Hot Mug - Black', img: 'r3.jpg', t: 127 });
    expect(black.q).toMatchObject({ ry: 120, jd: 7 });
    expect(hot.rows[0].i).toBe('FG04010017'); // catalogue order (row 3 first)
    expect(hot.rows.length).toBeGreaterThan(20); // every catalogue mug is listed, stock or not
    const oth = R.groups.find((g) => g.key === 'oth')!;
    expect(oth.rows.map((r) => r.i)).toEqual(['FG04010999']); // not the PK sticker, not the variant
    expect(R.total).toBe(127); // other mugs are not in the grand total
    expect(R.cols.ry).toBe(120);
  });
});
