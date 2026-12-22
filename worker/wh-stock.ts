// Usable stock from the Warehouse department's On Hand report, by the same rule as the Warehouse screens.

/** A line of the saved On Hand report: warehouse, item, quantity without subinventory, name, unit, quantity by subinventory. */
export type OnHandRow = [string, string, number, string, string, Record<string, number> | null];

// The Warehouse screens' subinventory table (team file, 15 Nov 2026): main and receiving are usable, defective is not.
const SUBTAB: Record<string, 'main' | 'rcv' | 'def'> = {
  SW10111: 'main', SW10112: 'rcv', SW10113: 'def', SW10114: 'main', SW10115: 'rcv', SW10116: 'def',
  SW10121: 'main', SW10122: 'rcv', SW10123: 'def', SW10411: 'main', SW10412: 'rcv', SW10413: 'def',
  SW20111: 'main', SW20112: 'rcv', SW20113: 'def', SW20411: 'main', SW20412: 'rcv', SW20413: 'def',
  SW30211: 'main', SW30212: 'rcv', SW30213: 'def', SW40113: 'main', SW40112: 'rcv', SW40111: 'def',
  SW50311: 'main', SW50312: 'rcv', SW50313: 'def',
};

/** STAGE is picked for shipping; the team's overrides win; unlisted codes ending in 2 are receiving. */
function usable(sub: string, overrides: Record<string, string>) {
  const s = sub.trim().toUpperCase();
  if (!s) return true;
  if (s.startsWith('STAGE')) return false;
  if (overrides[s]) return overrides[s] === 'main';
  if (SUBTAB[s]) return SUBTAB[s] !== 'def';
  return s.endsWith('2');
}

/** Usable stock per item code: all warehouses together, or one warehouse. */
export function usableStock(rows: OnHandRow[], overrides: Record<string, string>, warehouse?: string) {
  const out = new Map<string, number>();
  for (const [wh, item, qty, , , subs] of rows) {
    if (warehouse && wh !== warehouse) continue;
    let q = Number(qty) || 0;
    for (const [sub, v] of Object.entries(subs ?? {})) if (usable(sub, overrides)) q += Number(v) || 0;
    out.set(item, (out.get(item) ?? 0) + q);
  }
  for (const [k, v] of out) out.set(k, Math.round(v * 100) / 100);
  return out;
}

/** The latest On Hand report and the team's subinventory overrides, as saved by the Warehouse screens. */
export async function latestOnHand(db: D1Database) {
  const [oh, sm] = await Promise.all([
    db.prepare("SELECT data FROM inv_docs WHERE col = 'up' AND id = 'oh'").first<{ data: string }>(),
    db.prepare("SELECT data FROM inv_docs WHERE col = 'cfg' AND id = 'submap'").first<{ data: string }>(),
  ]);
  if (!oh) return null;
  const report = JSON.parse(oh.data) as { date?: string; rows?: OnHandRow[] };
  const date = String(report.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const overrides = sm ? ((JSON.parse(sm.data) as { m?: Record<string, string> }).m ?? {}) : {};
  return { date, rows: report.rows ?? [], overrides };
}
