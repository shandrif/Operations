// Roastery maintenance: planned jobs against the day they were done, and machine downtime.
// Pure functions shared by the API and the screens.

const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export type JobKind = 'done' | 'late' | 'running' | 'overdue' | 'due' | 'upcoming';

/**
 * Where a job stands. Ended: on time or late, by the day it ended against its planned date. Started and not ended:
 * in progress. Not started: overdue, due or coming.
 */
export function jobStatus(planned: string, started: string | null, ended: string | null, today: string): { kind: JobKind; days: number; label: string } {
  if (ended) {
    const late = day(ended.slice(0, 10)) - day(planned);
    return late > 0 ? { kind: 'late', days: late, label: `Done ${plural(late, 'day')} late` } : { kind: 'done', days: 0, label: 'Done on time' };
  }
  if (started) return { kind: 'running', days: 0, label: 'In progress' };
  const d = day(today) - day(planned);
  if (d > 0) return { kind: 'overdue', days: d, label: `Overdue ${plural(d, 'day')}` };
  if (d === 0) return { kind: 'due', days: 0, label: 'Due today' };
  return { kind: 'upcoming', days: -d, label: d === -1 ? 'Due tomorrow' : `In ${-d} days` };
}

/** A date and time of day as the form sends it: YYYY-MM-DDTHH:MM. */
export function dateTime(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return false;
  const t = new Date(`${s}:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 16) === s;
}

/** Hours a machine was down, from going down to being back up. */
export const downtimeHours = (down: string, up: string) => (Date.parse(`${up}:00Z`) - Date.parse(`${down}:00Z`)) / 3_600_000;

/** How long something took, from start to end: 45 min, 3 h 20 min, or 2 days 4 h. */
export function duration(from: string, to: string) {
  const mins = Math.max(0, Math.round((Date.parse(`${to}:00Z`) - Date.parse(`${from}:00Z`)) / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d) return `${plural(d, 'day')}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}
