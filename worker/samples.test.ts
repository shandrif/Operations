import { describe, expect, it } from 'vitest';
import { newRows, uploadNew, parseDate, parseResult, readSheet, sheetKey } from './samples';

const TODAY = '2026-12-17';

describe('parseDate', () => {
  it('reads the day-first dates the sheet uses', () => {
    expect(parseDate('23-08-2026', TODAY)).toEqual({ date: '2026-08-23' });
    expect(parseDate('5/9/2026', TODAY)).toEqual({ date: '2026-09-05' });
    expect(parseDate('14/09/2026', TODAY)).toEqual({ date: '2026-09-14' });
    expect(parseDate('2026-10-01', TODAY)).toEqual({ date: '2026-10-01' });
  });
  it('leaves empty cells empty', () => {
    expect(parseDate('', TODAY)).toEqual({ date: null });
  });
  it('refuses dates that cannot be read, do not exist, or are in the future, and says why', () => {
    expect(parseDate('Natural', TODAY).date).toBeNull();
    expect(parseDate('Natural', TODAY).issue).toMatch(/Natural/);
    expect(parseDate('6/13/2026', TODAY).date).toBeNull(); // month 13
    expect(parseDate('31/02/2026', TODAY).date).toBeNull();
    expect(parseDate('20/10/2027', TODAY).date).toBeNull(); // dragged-down year
    expect(parseDate('3/10-/2026', TODAY).date).toBeNull();
  });
});

describe('parseResult', () => {
  it('maps the words the team uses', () => {
    expect(parseResult('Approved')).toEqual({ result: 'approved' });
    expect(parseResult('Not Approved')).toEqual({ result: 'not_approved' });
    expect(parseResult('underprocess')).toEqual({ result: 'pending' });
    expect(parseResult('')).toEqual({ result: 'pending' });
  });
  it('keeps anything else as a note so nothing is lost', () => {
    expect(parseResult('Approved For Espresso')).toEqual({ result: 'approved', note: 'Approved For Espresso' });
    expect(parseResult('b2c')).toEqual({ result: 'pending', note: 'Result in sheet: b2c' });
  });
});

describe('readSheet', () => {
  const rows = [
    ['New Green Beans Sample Report'],
    ['Origin/country', '', 'Supplier Name', '', 'Lot name', '', 'Process', '', 'Grade', 'Received date', '', 'beans status', '', 'RESULT/ SCORE', '', 'Other'],
    ['Ethiopia hambella', '', 'AL-Fanoos', '', '521', '', 'natural', '', '_', '23-08-2026', '', 'ROASTED', '', 'Approved'],
    ['Colombia', '', 'Origin Coffee', '', '_', '', 'infused With Stawberry', '', '', '20/10/2027', '', 'ROASTED', '', 'Not Approved', '', 'too sweet'],
    ['', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['Brazil', '', 'Kafa Coffee', '', 'E260371', '', 'natural', '', 'G1', '1/10/2026', '', 'ROASTED', '', 'Approved For Espresso'],
  ];
  it('finds the header row and reads each sample under it', () => {
    const { samples, missing } = readSheet(rows, TODAY);
    expect(missing).toEqual([]);
    expect(samples).toHaveLength(3);
    expect(samples[0]).toEqual({
      origin: 'Ethiopia hambella', supplier: 'AL-Fanoos', lot: '521', process: 'natural', grade: '', received_date: '2026-08-23',
      bean_status: 'ROASTED', result: 'approved', cupping_score: null, note: '', row: 3, sheet_date: '23-08-2026', issues: [],
    });
  });
  it('keeps an unreadable date as a note and flags it', () => {
    const s = readSheet(rows, TODAY).samples[1];
    expect(s.received_date).toBeNull();
    expect(s.note).toBe('too sweet. Received date in sheet: 20/10/2027');
    expect(s.issues).toHaveLength(1);
  });
  it('turns "_" and "-" placeholders into empty fields and keeps extra result words', () => {
    const s = readSheet(rows, TODAY).samples[2];
    expect(s.lot).toBe('E260371');
    expect(s.grade).toBe('G1');
    expect(s.result).toBe('approved');
    expect(s.note).toBe('Approved For Espresso');
  });
  it('reads a cupping score column when there is one', () => {
    const { samples } = readSheet([['Origin', 'Supplier', 'Cupping score'], ['Kenya AA', 'X', '86.5'], ['Kenya AB', 'X', '120']], TODAY);
    expect(samples[0].cupping_score).toBe(86.5);
    expect(samples[1].cupping_score).toBeNull();
    expect(samples[1].issues[0]).toMatch(/120/);
  });
  it('says which columns it could not find', () => {
    expect(readSheet([['Name', 'Qty'], ['a', '1']], TODAY)).toEqual({ samples: [], missing: ['Origin'] });
  });
});

describe('sheetKey', () => {
  it('matches the same sheet row whatever the case or spacing', () => {
    const a = { origin: 'Ethiopia  Hambella', supplier: 'AL-Fanoos', lot: '521', process: 'Natural', sheet_date: '23-08-2026' };
    const b = { origin: 'ethiopia hambella', supplier: 'al-fanoos ', lot: '521', process: 'natural', sheet_date: '23-08-2026' };
    expect(sheetKey(a)).toBe(sheetKey(b));
    expect(sheetKey({ ...a, lot: '522' })).not.toBe(sheetKey(b));
  });
  it('tells apart samples whose dates could not be read, by the text the sheet shows', () => {
    const a = { origin: 'Colombia', supplier: 'Origin Coffee', lot: '', process: 'natural', sheet_date: '20/10/2027' };
    expect(sheetKey(a)).not.toBe(sheetKey({ ...a, sheet_date: '3/10-/2026' }));
  });
});

describe('newRows', () => {
  it('skips rows already uploaded, one for one, so a sheet uploaded twice adds nothing the second time', () => {
    expect(newRows(['a', 'b', 'c'], ['b'])).toEqual([true, false, true]);
    expect(newRows(['a', 'a'], [])).toEqual([true, true]);
    expect(newRows(['a', 'a'], ['a', 'a'])).toEqual([false, false]);
    expect(newRows(['a', 'a', 'a'], ['a'])).toEqual([false, true, true]);
  });
});

describe('uploadNew', () => {
  const row = { origin: 'Kenya AA', supplier: 'X', lot: '', process: 'washed', received_date: '2026-12-10', sheet_date: '10/12/2026' };
  it('treats a sample entered by hand with the same details as already here, one for one', () => {
    const hand = { ...row, sheet_key: null };
    expect(uploadNew([row, row], [hand])).toEqual({ isNew: [false, true], byHand: [{ row: 0, sample: 0 }] });
    expect(uploadNew([row], [{ ...hand, received_date: '2026-12-11' }]).isNew).toEqual([true]);
  });
  it('keeps matching an uploaded sample by its sheet row after its details are changed in the app', () => {
    const up = { ...row, received_date: '2026-12-01', origin: 'Kenya AA Nyeri', sheet_key: sheetKey(row) };
    expect(uploadNew([row], [up])).toEqual({ isNew: [false], byHand: [] });
  });
});

describe('readSheet limits', () => {
  it('cuts long text to what the app stores and gives the sheet row number', () => {
    const s = readSheet([['Origin', 'Supplier'], [], ['x'.repeat(200), 'y'.repeat(100)]], TODAY).samples[0];
    expect(s.origin).toHaveLength(120);
    expect(s.supplier).toHaveLength(80);
    expect(s.row).toBe(3);
  });
});
