// Roasting by blend, like the roastery's PRODUCTION UPDATES sheet: each day, the number of batches of each blend.
// Kg comes from each blend's kg a batch, kept on every line as it was saved, so changing a blend later does not
// change past days. Pure functions shared by the API, the screens and the Excel export.

export type Group = 'espresso' | 'drip' | 'other';
export const GROUPS: Group[] = ['espresso', 'drip', 'other'];
export const GROUP_LABEL: Record<Group, string> = { espresso: 'Espresso', drip: 'Drip', other: 'Other' };

export interface Blend { id: number; name: string; grp: Group; green_kg: number; roasted_kg: number; machine_id: number | null; active: number }
/** One blend on one day. minutes and staff come from the blend's roaster when the line was saved; empty if it had none. */
export interface RoastLine { date: string; blend_id: number; batches: number; green_per_batch: number; roasted_per_batch: number; minutes: number | null; staff: number | null }
export interface RoastDay { date: string; rejection_kg: number | null; note: string }

export const lineKg = (l: Pick<RoastLine, 'batches' | 'green_per_batch' | 'roasted_per_batch'>) => ({
  green_kg: l.batches * l.green_per_batch,
  roasted_kg: l.batches * l.roasted_per_batch,
});

interface Sums { batches: number; green_kg: number; roasted_kg: number }
const per = (a: number, b: number) => (b > 0 ? a / b : null);

export function summarise(blends: Blend[], lines: RoastLine[], days: RoastDay[]) {
  const total = { batches: 0, green_kg: 0, roasted_kg: 0, rejection_kg: 0, machine_hours: 0, labour_hours: 0 };
  let kgTimed = 0;
  let kgStaffed = 0;
  const byBlend = new Map<number, Sums>();
  const byGroup: Record<Group, Sums> = { espresso: { batches: 0, green_kg: 0, roasted_kg: 0 }, drip: { batches: 0, green_kg: 0, roasted_kg: 0 }, other: { batches: 0, green_kg: 0, roasted_kg: 0 } };
  const dayMap = new Map<string, { date: string; batches: number; green_kg: number; roasted_kg: number; rejection_kg: number | null; note: string; by_blend: Record<number, number> }>();
  const dayOf = (date: string) => {
    let d = dayMap.get(date);
    if (!d) dayMap.set(date, (d = { date, batches: 0, green_kg: 0, roasted_kg: 0, rejection_kg: null, note: '', by_blend: {} }));
    return d;
  };
  const grpOf = new Map(blends.map((b) => [b.id, b.grp]));

  for (const l of lines) {
    const kg = lineKg(l);
    total.batches += l.batches;
    total.green_kg += kg.green_kg;
    total.roasted_kg += kg.roasted_kg;
    const b = byBlend.get(l.blend_id) ?? { batches: 0, green_kg: 0, roasted_kg: 0 };
    b.batches += l.batches;
    b.green_kg += kg.green_kg;
    b.roasted_kg += kg.roasted_kg;
    byBlend.set(l.blend_id, b);
    const g = byGroup[grpOf.get(l.blend_id) ?? 'other'];
    g.batches += l.batches;
    g.green_kg += kg.green_kg;
    g.roasted_kg += kg.roasted_kg;
    const d = dayOf(l.date);
    d.batches += l.batches;
    d.green_kg += kg.green_kg;
    d.roasted_kg += kg.roasted_kg;
    d.by_blend[l.blend_id] = (d.by_blend[l.blend_id] ?? 0) + l.batches;
    // Per-hour figures pair kg with the time it took, so a line without minutes adds nothing to either side.
    if (l.minutes) {
      const h = (l.batches * l.minutes) / 60;
      total.machine_hours += h;
      kgTimed += kg.roasted_kg;
      if (l.staff) {
        total.labour_hours += h * l.staff;
        kgStaffed += kg.roasted_kg;
      }
    }
  }
  for (const x of days) {
    const d = dayOf(x.date);
    d.rejection_kg = x.rejection_kg;
    d.note = x.note;
    total.rejection_kg += x.rejection_kg ?? 0;
  }

  const green_in_kg = total.green_kg + total.rejection_kg; // all green used: batches plus rejection, like the sheet
  const share = (s: Sums) => ({ ...s, share_pct: total.green_kg > 0 ? (s.green_kg / total.green_kg) * 100 : null });
  return {
    total: {
      ...total,
      green_in_kg,
      yield_pct: green_in_kg > 0 ? (total.roasted_kg / green_in_kg) * 100 : null,
      kg_per_machine_hour: per(kgTimed, total.machine_hours),
      kg_per_labour_hour: per(kgStaffed, total.labour_hours),
    },
    groups: Object.fromEntries(GROUPS.map((g) => [g, share(byGroup[g])])) as Record<Group, Sums & { share_pct: number | null }>,
    blends: blends.filter((b) => byBlend.has(b.id)).map((b) => ({ blend_id: b.id, name: b.name, grp: b.grp, ...share(byBlend.get(b.id)!) })),
    days: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, green_in_kg: d.green_kg + (d.rejection_kg ?? 0) })),
  };
}
export type RoastSummary = ReturnType<typeof summarise>;
