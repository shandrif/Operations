import { todayLocal } from '@/format';
import type { MeetingInput, Note } from '../../../worker/meetings';
import type { PoRow, PrRow, ReportKind } from '../../../worker/procurement-calc';

/** The latest report of one kind, with the documents of the report before it. */
export interface Latest<T> {
  date: string;
  rows: T[];
  previous: { date: string; documents: string[] } | null;
}
export interface Upload {
  id: number;
  kind: ReportKind;
  report_date: string;
  file_name: string;
  documents: number;
  lines: number;
  uploaded_at: string;
  uploaded_by_name: string | null;
}
export interface Meeting {
  id: number;
  supplier: string;
  date: string;
  notes: Note;
  notes_text: string;
  created_by_name: string | null;
}
export interface ProcurementData {
  pr: Latest<PrRow> | null;
  po: Latest<PoRow> | null;
  uploads: Upload[]; // newest report first
  meetings: Meeting[]; // newest first
  answers: { week_start: string; report_date: string; had_meetings: number }[]; // newest week first
  suppliers: string[];
}

export const blankMeeting = (): MeetingInput => ({ supplier: '', date: todayLocal(), notes: { type: 'doc', content: [] } });

export const NO_BUYER = 'No buyer yet';
/** The buyer filter's value for lines without a buyer, in the address and the select. */
export const NONE = 'none';
export const isNew = (l: Latest<unknown>, doc: string) => !!l.previous && !l.previous.documents.includes(doc);
