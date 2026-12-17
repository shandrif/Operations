// Roastery overtime: who worked extra hours, on which day and why. Pure functions shared by the API and the screens.

export interface OvertimeLine { employee_id: string; name: string; date: string; hours: number }
const key = (id: string) => id.trim().toUpperCase();

/** Hours and days of overtime per employee (matched by employee id; the first name seen is shown), most hours first. */
export function overtimeByEmployee(rows: OvertimeLine[]) {
  const by = new Map<string, { employee_id: string; name: string; hours: number; dates: Set<string> }>();
  for (const r of rows) {
    const k = key(r.employee_id);
    const e = by.get(k) ?? { employee_id: r.employee_id.trim(), name: r.name, hours: 0, dates: new Set<string>() };
    e.hours += r.hours;
    e.dates.add(r.date);
    by.set(k, e);
  }
  return [...by.values()]
    .map(({ dates, ...e }) => ({ ...e, days: dates.size }))
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
}
