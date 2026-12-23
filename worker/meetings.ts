// Supplier meetings: the rules for the notes and the weekly question, shared by the API and the screens.
// Notes are kept as the editor's document (a tree of typed nodes), never as HTML, and only the toolbar's formatting is kept.
import { addDays } from './roastery-calc';

export interface Mark { type: string; attrs?: Record<string, unknown> }
export interface Note { type: string; attrs?: Record<string, unknown>; content?: Note[]; marks?: Mark[]; text?: string }
export interface MeetingInput { supplier: string; date: string; notes: Note }

export const MAX_SUPPLIER = 200;
const MAX_TEXT = 20_000;
const MAX_DEPTH = 40;
const BLOCKS = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem']);
const MARKS = new Set(['bold', 'italic', 'underline']);

/** Web and email links only: anything else (javascript:, data:) is dropped. */
export const safeLink = (href: unknown): href is string => typeof href === 'string' && href.length <= 2000 && /^(https?:\/\/|mailto:)\S+$/i.test(href);

function cleanMarks(marks: unknown): Mark[] {
  if (!Array.isArray(marks)) return [];
  return marks.flatMap((m: Mark | null): Mark[] => {
    if (m && MARKS.has(m.type)) return [{ type: m.type }];
    if (m?.type === 'link' && safeLink(m.attrs?.href)) return [{ type: 'link', attrs: { href: m.attrs!.href } }];
    return [];
  });
}

function cleanNode(n: unknown, depth: number): Note[] {
  if (depth > MAX_DEPTH) throw new Error('The notes have too many nested lists.');
  if (!n || typeof n !== 'object') return [];
  const { type, text, marks, content } = n as Note;
  if (type === 'text') {
    if (typeof text !== 'string' || !text) return [];
    const m = cleanMarks(marks);
    return [m.length ? { type, text, marks: m } : { type, text }];
  }
  if (type === 'hardBreak') return [{ type }];
  const inside = Array.isArray(content) ? content.flatMap((c) => cleanNode(c, depth + 1)) : [];
  if (!BLOCKS.has(type)) return inside; // the words stay, the unknown wrapping goes
  return [{ type, ...(type === 'heading' ? { attrs: { level: 3 } } : {}), ...(inside.length ? { content: inside } : {}) }];
}

export function cleanNotes(notes: unknown): Note {
  if (!notes || typeof notes !== 'object' || (notes as Note).type !== 'doc') throw new Error('The notes could not be read.');
  const content = Array.isArray((notes as Note).content) ? (notes as Note).content!.flatMap((c) => cleanNode(c, 1)) : [];
  return { type: 'doc', content };
}

/** The notes as plain text, for the search, the export and the activity log. */
export function notesText(n: Note): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  const parts = (n.content ?? []).map(notesText);
  if (n.type === 'bulletList') return parts.map((x) => `• ${x}`).join('\n');
  if (n.type === 'orderedList') return parts.map((x, i) => `${i + 1}. ${x}`).join('\n');
  return parts.join(n.type === 'doc' || n.type === 'listItem' ? '\n' : '');
}

/** One meeting as sent by the form. Throws with a message for the user. */
export function cleanMeeting(m: unknown, today: string) {
  const { supplier, date, notes } = (m ?? {}) as Partial<MeetingInput>;
  const name = typeof supplier === 'string' ? supplier.replace(/\s+/g, ' ').trim() : '';
  if (!name) throw new Error('Enter the name of the supplier you met.');
  if (name.length > MAX_SUPPLIER) throw new Error('The supplier name is too long.');
  const t = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== date) throw new Error(`Enter the date of the meeting with ${name}.`);
  if (date > today) throw new Error(`The meeting with ${name} is in the future.`);
  const clean = cleanNotes(notes);
  const text = notesText(clean).trim();
  if (!text) throw new Error(`Write what you and ${name} discussed.`);
  if (text.length > MAX_TEXT) throw new Error(`The notes on ${name} are too long.`);
  return { supplier: name, date: date as string, notes: clean, text };
}

/** The date of the latest answered report when the answer was No and no meeting was added for that week since, else null. */
export function noMeetingsFor(answers: { report_date: string; had_meetings: number }[], meetings: { date: string }[]): string | null {
  const last = answers[0]; // newest first
  if (!last || last.had_meetings) return null;
  const from = addDays(last.report_date, -6);
  return meetings.some((m) => m.date >= from) ? null : last.report_date;
}
