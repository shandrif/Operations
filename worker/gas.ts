// Gas available in the roastery: each reading of how much is left. Pure functions shared by the API and the screens.

export const GAS_UNITS = ['kg', 'L', '%', 'cylinders'] as const;
export type GasUnit = (typeof GAS_UNITS)[number];
export interface GasReading { id: number; date: string; amount: number; unit: string }

/** Readings newest first, each with the change since the reading before it in the same unit (null for the first). */
export function gasHistory<R extends GasReading>(rows: R[]): (R & { change: number | null })[] {
  const oldest = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const last = new Map<string, number>();
  const out = oldest.map((r) => {
    const prev = last.get(r.unit);
    last.set(r.unit, r.amount);
    return { ...r, change: prev === undefined ? null : Math.round((r.amount - prev) * 1000) / 1000 || 0 }; // || 0 turns -0 into 0
  });
  return out.reverse();
}
