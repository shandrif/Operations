import { describe, expect, it } from 'vitest';
import { ageBands, byBuyer, category, changes, parseReport, reportDate, sarTotal, type PoRow, type PrRow } from './procurement-calc';

const PO_HEAD = ['Order', 'Description', 'Supplier', 'Ordered', 'Currency', 'Status', 'Creation Date', 'Buyer', 'Requisition'];
const PR_HEAD = ['Requisition', 'Line', 'Item', 'Line Description', 'Requester', 'Quantity', 'UOM', 'Currency', 'Deliver-to Location', 'Buyer', 'Category Name', 'Creation Date'];
const PO1 = ['PO8411', 'Burner service', 'Alitaliya', '16200', 'AED', 'Pending Approval', '2026-12-17', 'Faris, Muhammed', 'PR3982'];
const PR1 = ['PR3678', '2', 'RM01010028', 'Green Bean\u00a0Coffee', 'Ahmed Moussa', '25000', 'Kilogram', 'SAR', 'Production Main WH- Riyadh', '', 'Raw_Material.Coffee_products.Green_Beans', '2026-11-15'];

const po = (o: Partial<PoRow>): PoRow => ({ order_no: 'PO1', description: '', supplier: 'S', amount: 100, currency: 'SAR', status: 'Pending Approval', created: '2026-12-01', buyer: 'A', requisition: 'PR1', ...o });
const pr = (o: Partial<PrRow>): PrRow => ({ requisition: 'PR1', line: 1, item: 'I', description: '', requester: 'R', quantity: 1, uom: 'Each', currency: 'SAR', location: 'L', buyer: 'A', category: '', created: '2026-12-01', ...o });

describe('parseReport', () => {
  it('reads the PO report', () => {
    expect(parseReport([PO_HEAD, PO1])).toEqual({
      kind: 'po',
      rows: [{ order_no: 'PO8411', description: 'Burner service', supplier: 'Alitaliya', amount: 16200, currency: 'AED', status: 'Pending Approval', created: '2026-12-17', buyer: 'Faris, Muhammed', requisition: 'PR3982' }],
    });
  });
  it('reads the PR report, with an empty buyer and a non-breaking space', () => {
    const r = parseReport([PR_HEAD, PR1]);
    expect(r.kind).toBe('pr');
    expect(r.rows[0]).toMatchObject({ requisition: 'PR3678', line: 2, description: 'Green Bean Coffee', quantity: 25000, buyer: '', created: '2026-11-15' });
  });
  it('finds columns by heading, in any order, below a title row, and skips empty rows', () => {
    const flip = (r: string[]) => [...r].reverse();
    expect(parseReport([['Pending POs'], flip(PO_HEAD), flip(PO1), ['', '']]).rows).toEqual(parseReport([PO_HEAD, PO1]).rows);
  });
  it('accepts a report with nothing pending', () => {
    expect(parseReport([PO_HEAD])).toEqual({ kind: 'po', rows: [] });
  });
  it('refuses a file that is neither report, and names a missing column', () => {
    expect(() => parseReport([['Item', 'Stock'], ['a', '1']])).toThrow(/not a Pending PRs or Pending POs/);
    expect(() => parseReport([PO_HEAD.filter((h) => h !== 'Supplier'), []])).toThrow(/Supplier/);
  });
  it('refuses rows it cannot read, by row number', () => {
    const bad = [...PO1];
    bad[3] = 'abc';
    expect(() => parseReport([PO_HEAD, PO1, bad])).toThrow(/Row 3: Ordered/);
    const noDate = [...PR1];
    noDate[11] = '';
    expect(() => parseReport([PR_HEAD, noDate])).toThrow(/Row 2: Creation Date/);
    noDate[11] = '11/12/2026'; // November or December: not guessed
    expect(() => parseReport([PR_HEAD, noDate])).toThrow(/Row 2: Creation Date/);
    const noAmount = [...PO1];
    noAmount[3] = '';
    expect(() => parseReport([PO_HEAD, noAmount])).toThrow(/Row 2: Ordered/);
  });
  it('refuses the same order twice, which would double its value, but keeps a split requisition line', () => {
    expect(() => parseReport([PO_HEAD, PO1, PO1])).toThrow(/PO8411.*twice/);
    expect(parseReport([PR_HEAD, PR1, PR1]).rows).toHaveLength(2);
  });
});

describe('reportDate', () => {
  it('reads the date in the file name, day first', () => {
    expect(reportDate('Pending_POs_20-12-2026.xlsx')).toBe('2026-12-20');
    expect(reportDate('1da1792f-Pending PRs 3.1.2027 (1).xlsx')).toBe('2027-01-03');
    expect(reportDate('Pending POs 2026-12-20.xlsx')).toBe('2026-12-20');
  });
  it('gives null without a real date', () => {
    expect(reportDate('Pending_POs.xlsx')).toBeNull();
    expect(reportDate('Pending_POs_31-02-2026.xlsx')).toBeNull();
  });
});

describe('sarTotal', () => {
  it('converts the pegged currencies and names the ones left out', () => {
    const t = sarTotal([po({ amount: 100 }), po({ amount: 100, currency: 'USD' }), po({ amount: 3672.5, currency: 'AED' }), po({ amount: 50, currency: 'EUR' }), po({ amount: 25, currency: 'EUR' })]);
    expect(t.sar).toBeCloseTo(100 + 375 + 3750);
    expect(t.other).toEqual([{ currency: 'EUR', amount: 75 }]);
  });
});

describe('ageBands', () => {
  it('counts documents once, on the band edges', () => {
    const rows = [
      { id: 'a', created: '2026-12-20' }, // 0
      { id: 'a', created: '2026-12-20' }, // the same PR, second line
      { id: 'b', created: '2026-12-13' }, // 7
      { id: 'c', created: '2026-12-12' }, // 8
      { id: 'd', created: '2026-11-20' }, // 30
      { id: 'e', created: '2026-11-19' }, // 31
      { id: 'f', created: '2026-09-21' }, // 90
      { id: 'g', created: '2026-09-20' }, // 91
    ];
    expect(ageBands(rows, '2026-12-20')).toEqual([2, 2, 1, 1, 1]);
  });
});

describe('byBuyer', () => {
  it('adds up each buyer, with lines without a buyer first', () => {
    const r = byBuyer(
      [pr({ buyer: 'B' }), pr({ line: 2, buyer: 'B' }), pr({ requisition: 'PR2', buyer: '', created: '2026-08-01' })],
      [po({ buyer: 'B', amount: 10, currency: 'USD' }), po({ order_no: 'PO2', buyer: 'C', amount: 5 })],
    );
    expect(r).toEqual([
      { buyer: '', prs: 1, lines: 1, pos: 0, sar: 0 },
      { buyer: 'B', prs: 1, lines: 2, pos: 1, sar: 37.5 },
      { buyer: 'C', prs: 0, lines: 0, pos: 1, sar: 5 },
    ]);
  });
});

describe('changes', () => {
  it('counts new and cleared documents since the report before', () => {
    expect(changes(['a', 'b', 'b', 'c'], ['b', 'd'])).toEqual({ added: 2, cleared: 1 });
  });
});

describe('category', () => {
  it('tidies Oracle category names', () => {
    expect(category('Raw_Material.Dairy_products.Milk_')).toEqual(['Raw Material', 'Dairy products', 'Milk']);
    expect(category('Consumables.Cleaning__Materials.Chemical_Material')).toEqual(['Consumables', 'Cleaning Materials', 'Chemical Material']);
    expect(category('')).toEqual([]);
  });
});
