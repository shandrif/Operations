import type { Env } from './lib';

// Roastery stock from the Warehouse department's On Hand report: a roastery lot linked to an Oracle item code
// takes that item's usable stock as its count, on the report's date, each time the warehouse uploads the report.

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

/** Same rule as the Warehouse screens: STAGE is picked for shipping; the team's overrides win; unlisted codes ending in 2 are receiving. */
function usable(sub: string, overrides: Record<string, string>) {
  const s = sub.trim().toUpperCase();
  if (!s) return true;
  if (s.startsWith('STAGE')) return false;
  if (overrides[s]) return overrides[s] === 'main';
  if (SUBTAB[s]) return SUBTAB[s] !== 'def';
  return s.endsWith('2');
}

/** Usable stock per item code, all warehouses together. */
export function usableStock(rows: OnHandRow[], overrides: Record<string, string>) {
  const out = new Map<string, number>();
  for (const [, item, qty, , , subs] of rows) {
    let q = Number(qty) || 0;
    for (const [sub, v] of Object.entries(subs ?? {})) if (usable(sub, overrides)) q += Number(v) || 0;
    out.set(item, (out.get(item) ?? 0) + q);
  }
  for (const [k, v] of out) out.set(k, Math.round(v * 100) / 100);
  return out;
}

export interface LinkedLot { id: number; name: string; oracle_item: string; last_date: string | null; last_qty: number | null }

/** The counts to write: a lot counted by the roastery after the report keeps its count; unchanged figures are skipped. */
export function planWarehouseCounts(date: string, stock: Map<string, number>, lots: LinkedLot[]) {
  return lots
    .map((l) => ({ ...l, quantity: stock.get(l.oracle_item) ?? 0 }))
    .filter((l) => !l.last_date || l.last_date < date || (l.last_date === date && l.last_qty !== l.quantity))
    .map(({ id, name, oracle_item, quantity }) => ({ id, name, oracle_item, quantity }));
}

/** Writes the latest On Hand report into the linked roastery lots; returns the report date when anything changed. */
export async function syncBeanStock(env: Env, userId: number | null): Promise<string | null> {
  const db = env.DB;
  const [oh, sm, dept] = await Promise.all([
    db.prepare("SELECT data FROM inv_docs WHERE col = 'up' AND id = 'oh'").first<{ data: string }>(),
    db.prepare("SELECT data FROM inv_docs WHERE col = 'cfg' AND id = 'submap'").first<{ data: string }>(),
    db.prepare("SELECT id FROM departments WHERE slug = 'roastery'").first<{ id: number }>(),
  ]);
  if (!oh || !dept) return null;
  const report = JSON.parse(oh.data) as { date?: string; rows?: OnHandRow[] };
  const date = String(report.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const { results: lots } = await db
    .prepare(
      `SELECT i.id, i.name, i.oracle_item, l.date AS last_date, l.quantity AS last_qty FROM roastery_stock_items i
       LEFT JOIN roastery_stock_levels l ON l.item_id = i.id AND l.date = (SELECT MAX(date) FROM roastery_stock_levels WHERE item_id = i.id)
       WHERE i.active = 1 AND i.oracle_item <> ''`,
    )
    .all<LinkedLot>();
  if (!lots.length) return null;
  const overrides = sm ? ((JSON.parse(sm.data) as { m?: Record<string, string> }).m ?? {}) : {};
  const plan = planWarehouseCounts(date, usableStock(report.rows ?? [], overrides), lots);
  if (!plan.length) return null;
  await db.batch([
    ...plan.map((p) =>
      db
        .prepare(
          `INSERT INTO roastery_stock_levels (item_id, date, quantity, updated_by) VALUES (?, ?, ?, ?)
           ON CONFLICT (item_id, date) DO UPDATE SET quantity = excluded.quantity, updated_by = excluded.updated_by, updated_at = datetime('now')`,
        )
        .bind(p.id, date, p.quantity, userId),
    ),
    db
      .prepare('INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(userId, dept.id, 'update', 'stock', null, JSON.stringify({ date, source: 'Warehouse On Hand report', items: plan })),
  ]);
  return date;
}
