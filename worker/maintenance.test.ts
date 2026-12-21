import { describe, expect, it } from 'vitest';
import { dateTime, downtimeHours, duration, jobStatus } from './maintenance';

const TODAY = '2026-12-17';

describe('jobStatus', () => {
  it('compares the day the job ended with the planned date', () => {
    expect(jobStatus('2026-12-10', '2026-12-10T08:00', '2026-12-10T11:00', TODAY)).toEqual({ kind: 'done', days: 0, label: 'Done on time' });
    expect(jobStatus('2026-12-10', '2026-12-08T08:00', '2026-12-08T09:00', TODAY)).toEqual({ kind: 'done', days: 0, label: 'Done on time' });
    expect(jobStatus('2026-12-10', '2026-12-10T22:00', '2026-12-12T06:00', TODAY)).toEqual({ kind: 'late', days: 2, label: 'Done 2 days late' });
    expect(jobStatus('2026-12-10', '2026-12-11T08:00', '2026-12-11T09:00', TODAY).label).toBe('Done 1 day late');
  });
  it('shows a started job that has not ended as in progress', () => {
    expect(jobStatus('2026-12-15', '2026-12-16T09:00', null, TODAY)).toEqual({ kind: 'running', days: 0, label: 'In progress' });
  });
  it('says how far a job not started is from its planned date', () => {
    expect(jobStatus('2026-12-15', null, null, TODAY)).toEqual({ kind: 'overdue', days: 2, label: 'Overdue 2 days' });
    expect(jobStatus('2026-12-17', null, null, TODAY)).toEqual({ kind: 'due', days: 0, label: 'Due today' });
    expect(jobStatus('2026-12-18', null, null, TODAY)).toEqual({ kind: 'upcoming', days: 1, label: 'Due tomorrow' });
    expect(jobStatus('2027-01-01', null, null, TODAY)).toEqual({ kind: 'upcoming', days: 15, label: 'In 15 days' });
  });
  it('counts across month and year ends', () => {
    expect(jobStatus('2026-02-27', '2026-03-02T08:00', '2026-03-02T09:00', TODAY).days).toBe(3);
  });
});

describe('duration', () => {
  it('says how long it took, in minutes, hours or days', () => {
    expect(duration('2026-12-03T09:00', '2026-12-03T09:45')).toBe('45 min');
    expect(duration('2026-12-03T09:00', '2026-12-03T12:00')).toBe('3 h');
    expect(duration('2026-12-03T09:00', '2026-12-03T12:20')).toBe('3 h 20 min');
    expect(duration('2026-12-03T22:00', '2026-12-04T01:30')).toBe('3 h 30 min');
    expect(duration('2026-12-03T09:00', '2026-12-04T09:00')).toBe('1 day');
    expect(duration('2026-12-03T09:00', '2026-12-05T13:40')).toBe('2 days 4 h');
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
