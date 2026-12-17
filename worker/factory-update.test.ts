import { describe, expect, it } from 'vitest';
import { cleanSections, defaultTitle, updateRows } from './factory-update';

describe('defaultTitle', () => {
  it('names the last full week, like the 13 Dec 2026 slide titled Week 50', () => {
    expect(defaultTitle('2026-12-13')).toBe('Week 50');
    expect(defaultTitle('2026-12-17')).toBe('Week 50');
    expect(defaultTitle('2026-12-20')).toBe('Week 51');
  });
});

describe('cleanSections', () => {
  it('keeps any headings and points, trimmed, with level and status', () => {
    const out = cleanSections([
      { title: ' Coffee beans ', items: [{ text: ' Week 50 production : 55.4 Tons ', level: 0, status: '' }] },
      {
        title: 'Machines',
        items: [
          { text: 'Loring S70 Roaster updates', level: 0, status: '' },
          { text: 'Installations completed', level: 1, status: 'done' },
          { text: 'Final training pending', level: 1, status: 'pending' },
        ],
      },
    ]);
    expect(out).toEqual([
      { title: 'Coffee beans', items: [{ text: 'Week 50 production : 55.4 Tons', level: 0, status: '' }] },
      {
        title: 'Machines',
        items: [
          { text: 'Loring S70 Roaster updates', level: 0, status: '' },
          { text: 'Installations completed', level: 1, status: 'done' },
          { text: 'Final training pending', level: 1, status: 'pending' },
        ],
      },
    ]);
  });
  it('drops empty points and empty untitled headings', () => {
    expect(cleanSections([{ title: '', items: [{ text: '  ' }] }, { title: 'Notes', items: [{ text: '' }] }])).toEqual([{ title: 'Notes', items: [] }]);
  });
  it('defaults unknown level and status', () => {
    expect(cleanSections([{ title: 'A', items: [{ text: 'x', level: 7, status: 'weird' }] }])).toEqual([{ title: 'A', items: [{ text: 'x', level: 0, status: '' }] }]);
  });
  it('refuses something that is not a list of headings, or too much', () => {
    expect(() => cleanSections('x')).toThrow();
    expect(() => cleanSections([{ title: 'A', items: 'x' }])).toThrow();
    expect(() => cleanSections(Array.from({ length: 41 }, () => ({ title: 'A', items: [] })))).toThrow();
    expect(() => cleanSections([{ title: 'A', items: Array.from({ length: 101 }, () => ({ text: 'x' })) }])).toThrow();
  });
  it('refuses an update that is too large overall', () => {
    const big = Array.from({ length: 40 }, () => ({ title: 'A', items: Array.from({ length: 10 }, () => ({ text: 'x'.repeat(1000) })) }));
    expect(() => cleanSections(big)).toThrow('too long');
  });
  it('cuts very long text', () => {
    expect(cleanSections([{ title: 'T'.repeat(300), items: [{ text: 'x'.repeat(2000) }] }])[0]).toEqual({ title: 'T'.repeat(150), items: [{ text: 'x'.repeat(1000), level: 0, status: '' }] });
  });
});

describe('updateRows', () => {
  it('flattens updates into one row per point, headings without points still listed', () => {
    const rows = updateRows([
      { date: '2026-12-13', title: 'Week 50', sections: [{ title: 'Coffee beans', items: [{ text: 'a', level: 0, status: 'done' }, { text: 'b', level: 1, status: '' }] }, { title: 'Empty', items: [] }] },
    ]);
    expect(rows).toEqual([
      { date: '2026-12-13', title: 'Week 50', section: 'Coffee beans', point: 'a', level: 0, status: 'Done' },
      { date: '2026-12-13', title: 'Week 50', section: 'Coffee beans', point: 'b', level: 1, status: '' },
      { date: '2026-12-13', title: 'Week 50', section: 'Empty', point: '', level: 0, status: '' },
    ]);
  });
});
