// Gas available in the roastery: each tank's reading, in % full, and its low level. Pure functions shared by the API and the screens.

export interface GasReading { id: number; tank_id: number; date: string; pct: number }

/** Low when a reading is below the tank's low level. A tank without a low level is never low. */
export const isLow = (pct: number, lowPct: number | null | undefined) => lowPct != null && pct < lowPct;

/** Readings newest first, each with the change since the tank's reading before it (null for a tank's first). */
export function gasHistory<R extends GasReading>(rows: R[]): (R & { change: number | null })[] {
  const oldest = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const last = new Map<number, number>();
  const out = oldest.map((r) => {
    const prev = last.get(r.tank_id);
    last.set(r.tank_id, r.pct);
    return { ...r, change: prev === undefined ? null : Math.round((r.pct - prev) * 1000) / 1000 || 0 }; // || 0 turns -0 into 0
  });
  return out.reverse();
}

/** Each tank's newest reading (with its change), by tank id. */
export function latestByTank<R extends GasReading>(rows: R[]) {
  const latest = new Map<number, R & { change: number | null }>();
  for (const r of gasHistory(rows)) if (!latest.has(r.tank_id)) latest.set(r.tank_id, r);
  return latest;
}
