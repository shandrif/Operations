import { weekNumber } from '../worker/roastery-calc';

export { weekNumber };

// Number and date formatting used everywhere, so figures look the same on every screen.

const nf = (d: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmt = (n: number | null | undefined, decimals = 0) => (n == null || !Number.isFinite(n) ? '—' : nf(decimals).format(n));
export const fmtTons = (t: number | null | undefined) => (t == null ? '—' : `${fmt(t, 1)} t`);
export const unitLabel = (u: string) => (u === 'pcs' ? 'pcs' : u);

/** Today in the user's time zone, as YYYY-MM-DD. */
export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const asDate = (s: string) => new Date(`${s}T00:00:00`);
export const fmtDay = (s: string) => asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const fmtDate = (s: string | null | undefined) =>
  s ? asDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const fmtMonth = (m: string) => asDate(`${m}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
export const weekday = (s: string) => asDate(s).toLocaleDateString('en-GB', { weekday: 'short' });

export function addDays(s: string, n: number) {
  const d = asDate(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function shiftMonth(m: string, n: number) {
  const d = asDate(`${m}-01`);
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
// HM weeks run Sunday to Saturday; the same rules as the API (worker/roastery-calc.ts, with tests).
/** "Week 51" for the week starting on that Sunday; with year: "Week 51 2026". */
export function weekLabel(sunday: string, withYear = false) {
  const { year, week } = weekNumber(sunday);
  return withYear ? `Week ${week} ${year}` : `Week ${week}`;
}

/** Now in the user's time zone, as YYYY-MM-DDTHH:MM (what a datetime-local input holds). */
export function nowLocal() {
  const d = new Date();
  return `${todayLocal()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
/** "3 Dec, 09:00" for a YYYY-MM-DDTHH:MM value. */
export const fmtDateTime = (s: string) => `${fmtDay(s.slice(0, 10))}, ${s.slice(11, 16)}`;
