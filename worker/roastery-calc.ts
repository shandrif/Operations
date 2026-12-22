// Roastery formulas, kept identical to the Excel files the team used before.

/** Tons from a quantity in the product's unit. Products without a weight (UFO bags, cold brew) count as 0. */
export function tons(quantity: number, kgPerUnit: number | null): number {
  return kgPerUnit ? (quantity * kgPerUnit) / 1000 : 0;
}

/** Days on hand = quantity ÷ monthly target × 30. Null when there is no target. */
/** A product name without the "Roasted Coffee Beans" prefix every product carries. */
export const shortName = (n: string) =>
  n.replace(/^Roasted Coffee Beans\s*/i, '').replace(/^Roasted coffee\s*/i, '').replace(/^Roasted\s+/i, '').replace(/^\(([^()]*)\)\s*/, '$1 ').trim() || n;

/** Under this many days on hand a stock group is low. */
export const LOW_DAYS = 7;

export function daysOnHand(quantity: number, monthlyTarget: number | null): number | null {
  return monthlyTarget ? (quantity / monthlyTarget) * 30 : null;
}

/** Weekly utilisation % = weekly tons ÷ planned tons × 100. */
export function utilisation(weeklyTons: number | null, plannedTons: number | null): number | null {
  return weeklyTons == null || !plannedTons ? null : (weeklyTons / plannedTons) * 100;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

/** Sunday that starts the HM week (Sunday to Saturday) containing the date (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return ymd(d);
}

/**
 * Week number of a week starting on the given Sunday, counted like Excel's WEEKNUM:
 * week 1 is the week that holds 1 January. A week that spans New Year belongs to the new year.
 */
export function weekNumber(sunday: string): { year: number; week: number } {
  const year = Number(addDays(sunday, 6).slice(0, 4));
  const first = weekStart(`${year}-01-01`);
  return { year, week: Math.round((utc(sunday).getTime() - utc(first).getTime()) / 604800000) + 1 };
}

export function addDays(date: string, days: number): string {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
}

/** Output in tons for the 7 days starting at weekStart. */
export function weekOutputTons(
  entries: { date: string; product_id: number; quantity: number }[],
  kgPerUnit: Map<number, number | null>,
  weekStart: string,
): number {
  const end = addDays(weekStart, 6);
  return entries
    .filter((e) => e.date >= weekStart && e.date <= end)
    .reduce((sum, e) => sum + tons(e.quantity, kgPerUnit.get(e.product_id) ?? null), 0);
}

/** Every date of a month given as YYYY-MM. */
export function monthDays(month: string): string[] {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new Error('Month must be YYYY-MM.');
  const count = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
