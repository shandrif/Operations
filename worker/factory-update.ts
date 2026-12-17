// Roastery factory updates: free-form headings with points, so the factory can report anything week to week.
// No server imports: the screens reuse this file. Bad input throws a plain Error; the route turns it into a 400.
const fail = (_status: number, message: string): never => {
  throw new Error(message);
};

export type PointStatus = '' | 'pending' | 'done';
export interface Point { text: string; level: 0 | 1; status: PointStatus }
export interface Section { title: string; items: Point[] }
export interface FactoryUpdate { date: string; title: string; sections: Section[] }

import { addDays, weekNumber, weekStart } from './roastery-calc';

/** The automatic title: the last full week before the report date, as on the factory slide (13 Dec reports Week 50). */
export function defaultTitle(date: string): string {
  return `Week ${weekNumber(addDays(weekStart(date), -7)).week}`;
}

export const STATUS_LABEL: Record<PointStatus, string> = { '': '', pending: 'Pending', done: 'Done' };
const MAX_SECTIONS = 40;
const MAX_POINTS = 100;
/** Keeps an update and its before/after activity-log entry well inside D1's row size. */
const MAX_BYTES = 200_000;

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Checks and tidies what the editor sends: trims text, drops empty points and empty untitled headings. */
export function cleanSections(v: unknown): Section[] {
  if (!Array.isArray(v)) fail(400, 'The update must be a list of headings.');
  const list = v as unknown[];
  if (list.length > MAX_SECTIONS) fail(400, `An update can have at most ${MAX_SECTIONS} headings.`);
  const out: Section[] = [];
  for (const raw of list) {
    const sec = (raw ?? {}) as { title?: unknown; items?: unknown };
    if (sec.items !== undefined && !Array.isArray(sec.items)) fail(400, 'Each heading must have a list of points.');
    const items = (sec.items as unknown[] | undefined) ?? [];
    if (items.length > MAX_POINTS) fail(400, `A heading can have at most ${MAX_POINTS} points.`);
    const points: Point[] = [];
    for (const p of items) {
      const pt = (p ?? {}) as { text?: unknown; level?: unknown; status?: unknown };
      const text = s(pt.text, 1000);
      if (!text) continue;
      points.push({ text, level: pt.level === 1 ? 1 : 0, status: pt.status === 'done' || pt.status === 'pending' ? pt.status : '' });
    }
    const title = s(sec.title, 150);
    if (!title && !points.length) continue;
    out.push({ title, items: points });
  }
  if (new TextEncoder().encode(JSON.stringify(out)).length > MAX_BYTES) fail(400, 'This update is too long. Split it into two updates.');
  return out;
}

export interface UpdateRow { date: string; title: string; section: string; point: string; level: number; status: string }

/** One row per point, for the Excel export. */
export function updateRows(updates: FactoryUpdate[]): UpdateRow[] {
  const rows: UpdateRow[] = [];
  for (const u of updates)
    for (const sec of u.sections) {
      if (!sec.items.length) rows.push({ date: u.date, title: u.title, section: sec.title, point: '', level: 0, status: '' });
      for (const p of sec.items) rows.push({ date: u.date, title: u.title, section: sec.title, point: p.text, level: p.level, status: STATUS_LABEL[p.status] });
    }
  return rows;
}
