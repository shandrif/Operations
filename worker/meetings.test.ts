import { describe, expect, it } from 'vitest';
import { cleanMeeting, cleanNotes, notesText, noMeetingsFor, type Note } from './meetings';

const p = (...content: Note[]): Note => ({ type: 'paragraph', content });
const t = (text: string, ...marks: Note['marks'] & {}): Note => (marks.length ? { type: 'text', text, marks } : { type: 'text', text });
const doc = (...content: Note[]): Note => ({ type: 'doc', content });
const li = (s: string): Note => ({ type: 'listItem', content: [p(t(s))] });

describe('cleanNotes', () => {
  it('keeps the formatting on the toolbar', () => {
    const d = doc({ type: 'heading', attrs: { level: 3 }, content: [t('Prices')] }, p(t('Now ', { type: 'bold' }), t('lower', { type: 'italic' }, { type: 'underline' })), { type: 'bulletList', content: [li('one')] }, { type: 'orderedList', content: [li('two')] });
    expect(cleanNotes(d)).toEqual(d);
  });
  it('drops anything else but keeps its words', () => {
    const d = doc({ type: 'blockquote', attrs: { onclick: 'x' }, content: [p(t('quoted', { type: 'textStyle', attrs: { color: 'red' } }))] }, { type: 'image', attrs: { src: 'x' } } as Note);
    expect(cleanNotes(d)).toEqual(doc(p(t('quoted'))));
  });
  it('keeps web and email links only', () => {
    const link = (href: string) => doc(p(t('a', { type: 'link', attrs: { href, target: '_blank' } })));
    expect(cleanNotes(link('https://hm.sa/x'))).toEqual(doc(p(t('a', { type: 'link', attrs: { href: 'https://hm.sa/x' } }))));
    expect(cleanNotes(link('mailto:a@b.sa')).content![0].content![0].marks).toHaveLength(1);
    expect(cleanNotes(link('javascript:alert(1)'))).toEqual(doc(p(t('a'))));
    expect(cleanNotes(link(' java\nscript:alert(1)'))).toEqual(doc(p(t('a'))));
  });
  it('refuses what is not a document', () => {
    expect(() => cleanNotes('<b>x</b>')).toThrow(/could not be read/);
    expect(() => cleanNotes(null)).toThrow(/could not be read/);
    let deep: Note = p(t('x'));
    for (let i = 0; i < 100; i++) deep = { type: 'bulletList', content: [{ type: 'listItem', content: [deep] }] };
    expect(() => cleanNotes(doc(deep))).toThrow(/nested/);
  });
});

describe('notesText', () => {
  it('gives plain text with lines and list marks', () => {
    expect(notesText(doc(p(t('Hello '), t('there')), { type: 'bulletList', content: [li('a'), li('b')] }, { type: 'orderedList', content: [li('c'), li('d')] }, p(t('x'), { type: 'hardBreak' }, t('y'))))).toBe('Hello there\n• a\n• b\n1. c\n2. d\nx\ny');
  });
});

describe('cleanMeeting', () => {
  const ok = { supplier: '  Mawarid   Food ', date: '2026-12-17', notes: doc(p(t('Price'))) };
  it('tidies a meeting', () => {
    expect(cleanMeeting(ok, '2026-12-23')).toEqual({ supplier: 'Mawarid Food', date: '2026-12-17', notes: doc(p(t('Price'))), text: 'Price' });
  });
  it('needs a supplier, a real past date and something discussed', () => {
    expect(() => cleanMeeting({ ...ok, supplier: ' ' }, '2026-12-23')).toThrow(/supplier/i);
    expect(() => cleanMeeting({ ...ok, date: '2026-02-31' }, '2026-12-23')).toThrow(/date/i);
    expect(() => cleanMeeting({ ...ok, date: '2026-12-24' }, '2026-12-23')).toThrow(/future/i);
    expect(() => cleanMeeting({ ...ok, notes: doc(p(t('  '))) }, '2026-12-23')).toThrow(/Mawarid Food.*discussed/);
    expect(() => cleanMeeting({ ...ok, notes: doc(p(t('x'.repeat(20001)))) }, '2026-12-23')).toThrow(/too long/);
  });
});

describe('noMeetingsFor', () => {
  const no = { report_date: '2026-12-20', had_meetings: 0 };
  it('is the latest report week answered No, unless a meeting was added for it since', () => {
    expect(noMeetingsFor([no], [])).toBe('2026-12-20');
    expect(noMeetingsFor([no], [{ date: '2026-12-13' }])).toBe('2026-12-20');
    expect(noMeetingsFor([no], [{ date: '2026-12-14' }])).toBeNull();
    expect(noMeetingsFor([{ report_date: '2026-12-27', had_meetings: 1 }, no], [])).toBeNull();
    expect(noMeetingsFor([], [])).toBeNull();
  });
});
