import { describe, expect, it } from 'vitest';
import { dateTime, downtimeHours, jobStatus } from './maintenance';

const TODAY = '2026-12-17';

describe('jobStatus', () => {
  it('compares the done date with the planned date', () => {
    expect(jobStatus('2026-12-10', '2026-12-10', TODAY)).toEqual({ kind: 'done', days: 0, label: 'Done on time' });
    expect(jobStatus('2026-12-10', '2026-12-08', TODAY)).toEqual({ kind: 'done', days: 0, label: 'Done on time' });
    expect(jobStatus('2026-12-10', '2026-12-12', TODAY)).toEqual({ kind: 'late', days: 2, label: 'Done 2 days late' });
    expect(jobStatus('2026-12-10', '2026-12-11', TODAY).label).toBe('Done 1 day late');
  });
  it('says how far an open job is from its planned date', () => {
    expect(jobStatus('2026-12-15', null, TODAY)).toEqual({ kind: 'overdue', days: 2, label: 'Overdue 2 days' });
    expect(jobStatus('2026-12-17', null, TODAY)).toEqual({ kind: 'due', days: 0, label: 'Due today' });
    expect(jobStatus('2026-12-18', null, TODAY)).toEqual({ kind: 'upcoming', days: 1, label: 'Due tomorrow' });
    expect(jobStatus('2027-01-01', null, TODAY)).toEqual({ kind: 'upcoming', days: 15, label: 'In 15 days' });
  });
  it('counts across month and year ends', () => {
    expect(jobStatus('2026-02-27', '2026-03-02', TODAY).days).toBe(3);
  });
});

describe('downtimeHours', () => {
  it('gives the hours between going down and being back up', () => {
    expect(downtimeHours('2026-12-03T09:00', '2026-12-03T13:30')).toBe(4.5);
    expect(downtimeHours('2026-12-03T22:00', '2026-12-04T02:15')).toBe(4.25);
  });
});

describe('dateTime', () => {
  it('accepts a date and time of day, and refuses anything else', () => {
    expect(dateTime('2026-12-03T09:00')).toBe(true);
    expect(dateTime('2026-12-03T24:00')).toBe(false);
    expect(dateTime('2026-02-30T09:00')).toBe(false);
    expect(dateTime('2026-12-03 09:00')).toBe(false);
    expect(dateTime('2026-12-03')).toBe(false);
  });
});
