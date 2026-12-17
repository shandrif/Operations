import { describe, expect, it } from 'vitest';
import { aliasList, cleanPhone, filterBranches, findClash, normName, regionCounts, type BranchLike } from './branches-calc';

const b = (id: number, name: string, region: BranchLike['region'], extra: Partial<BranchLike> = {}): BranchLike => ({
  id,
  name,
  region,
  city: '',
  area_manager: '',
  rom_name: '',
  status: 'open',
  aliases: [],
  ...extra,
});

describe('normName', () => {
  it('ignores case, punctuation, extra spaces and the inline closed marker', () => {
    expect(normName('Mec-Jabal Alnour ')).toBe('MEC JABAL ALNOUR');
    expect(normName('SAIB BANK ( CLOSED )')).toBe('SAIB BANK');
    expect(normName('ALMARAI (CLOSED )')).toBe('ALMARAI');
    expect(normName('Al Naseem - Jeddah')).toBe(normName('AL NASEEM JEDDAH'));
  });
});

describe('regionCounts', () => {
  it('counts open branches per region and adds a grand total, as the No. of Branches sheet does', () => {
    const list = [
      b(1, 'Tahlia', 'Riyadh'),
      b(2, 'Yasmin', 'Riyadh'),
      b(3, 'SAIB', 'Riyadh', { status: 'closed' }),
      b(4, 'Al Ahsa', 'Eastern'),
      b(5, 'Abha Dabab', 'South'),
    ];
    const c = regionCounts(list);
    expect(c.rows.map((r) => [r.region, r.open, r.closed])).toEqual([
      ['Riyadh', 2, 1],
      ['Eastern', 1, 0],
      ['Western', 0, 0],
      ['North', 0, 0],
      ['South', 1, 0],
    ]);
    expect(c.total).toBe(4);
    expect(c.closed).toBe(1);
  });
  it('is zero for an empty list', () => {
    expect(regionCounts([]).total).toBe(0);
  });
});

describe('filterBranches', () => {
  const list = [
    b(1, 'Riyadh Kuzham', 'Riyadh', { aliases: ['RIYADH ALKHUZAM', 'Khuzam'], area_manager: 'DIBAKAR DAS', rom_name: 'NASEER MOHAMMAD' }),
    b(2, 'Jeddah Rehab', 'Western', { city: 'Jeddah', area_manager: 'NINO ROJA' }),
    b(3, 'Saudi Investment Bank', 'Riyadh', { status: 'closed', area_manager: 'ABDULLAH ALSHEHRI' }),
  ];
  it('finds a branch by any of its spellings', () => {
    expect(filterBranches(list, { q: 'khuzam' }).map((x) => x.id)).toEqual([1]);
  });
  it('searches city, area manager and ROM too', () => {
    expect(filterBranches(list, { q: 'jeddah' }).map((x) => x.id)).toEqual([2]);
    expect(filterBranches(list, { q: 'naseer' }).map((x) => x.id)).toEqual([1]);
  });
  it('filters by region, area manager and status', () => {
    expect(filterBranches(list, { region: 'Riyadh' }).map((x) => x.id)).toEqual([1, 3]);
    expect(filterBranches(list, { area_manager: 'NINO ROJA' }).map((x) => x.id)).toEqual([2]);
    expect(filterBranches(list, { status: 'closed' }).map((x) => x.id)).toEqual([3]);
    expect(filterBranches(list, {}).length).toBe(3);
  });
});

describe('cleanPhone', () => {
  it('turns the sheet spellings into one +966 form', () => {
    expect(cleanPhone('590401973')).toBe('+966590401973');
    expect(cleanPhone('+966 559090872')).toBe('+966559090872');
    expect(cleanPhone('0559090872')).toBe('+966559090872');
    expect(cleanPhone('')).toBe('');
  });
  it('keeps other international numbers and rejects junk', () => {
    expect(cleanPhone('+971 50 123 4567')).toBe('+971501234567');
    expect(cleanPhone('call me')).toBeNull();
    expect(cleanPhone('12')).toBeNull();
  });
});

describe('aliasList', () => {
  it('splits on commas and new lines, drops blanks, repeats and the name itself', () => {
    expect(aliasList('KHUZAM, Riyadh Alkhuzam\nkhuzam,, Riyadh Kuzham', 'Riyadh Kuzham')).toEqual(['KHUZAM', 'Riyadh Alkhuzam']);
    expect(aliasList(['A', 'a'], 'B')).toEqual(['A']);
  });
});

describe('findClash', () => {
  const list = [b(1, 'Riyadh Kuzham', 'Riyadh', { aliases: ['Khuzam'] }), b(2, 'Tahlia', 'Riyadh')];
  it('finds another branch that already uses a name or alias', () => {
    expect(findClash(list, 'KHUZAM', [], 0)).toBe('Riyadh Kuzham');
    expect(findClash(list, 'New one', ['tahlia'], 0)).toBe('Tahlia');
    expect(findClash(list, 'New one', [], 0)).toBeNull();
  });
  it('ignores the branch being edited', () => {
    expect(findClash(list, 'Riyadh Kuzham', ['Khuzam'], 1)).toBeNull();
  });
});
