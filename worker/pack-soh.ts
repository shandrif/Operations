import type { Env } from './lib';
import { latestOnHand, usableStock } from './wh-stock';

// Roastery packaging stock from the Warehouse department's On Hand report: a packaging material linked to an Oracle
// item code takes that item's usable stock in Production Main WH as its count, on the report's date.
export const PACK_WAREHOUSE = 'Production Main WH';

export interface LinkedMaterial { id: number; name: string; oracle_item: string; last_date: string | null; last_qty: number | null }

/** The counts to write: a count the roastery took after the report stays; unchanged figures are skipped. */
export function planPackCounts(date: string, stock: Map<string, number>, materials: LinkedMaterial[]) {
  return materials
    .map((m) => ({ ...m, quantity: stock.get(m.oracle_item) ?? 0 }))
    .filter((m) => !m.last_date || m.last_date < date || (m.last_date === date && m.last_qty !== m.quantity))
    .map(({ id, name, oracle_item, quantity }) => ({ id, name, oracle_item, quantity }));
}

/** Writes the latest On Hand report into the linked packaging materials; returns how many changed. */
export async function syncPackStock(env: Env, userId: number | null): Promise<number> {
  const db = env.DB;
  const [report, dept] = await Promise.all([latestOnHand(db), db.prepare("SELECT id FROM departments WHERE slug = 'roastery'").first<{ id: number }>()]);
  if (!report || !dept) return 0;
  // The latest count of each material: by date, then the order entered.
  const { results } = await db
    .prepare(
      `SELECT p.id, p.name, p.oracle_item, l.date AS last_date, l.quantity AS last_qty FROM roastery_pack_materials p
       LEFT JOIN roastery_pack_material_moves l ON l.id = (
         SELECT id FROM roastery_pack_material_moves WHERE material_id = p.id AND kind = 'count' ORDER BY date DESC, id DESC LIMIT 1)
       WHERE p.active = 1 AND p.oracle_item <> ''`,
    )
    .all<LinkedMaterial>();
  if (!results.length) return 0;
  const plan = planPackCounts(report.date, usableStock(report.rows, report.overrides, PACK_WAREHOUSE), results);
  if (!plan.length) return 0;
  await db.batch([
    ...plan.map((p) =>
      db
        .prepare("INSERT INTO roastery_pack_material_moves (material_id, date, kind, quantity, note, created_by) VALUES (?, ?, 'count', ?, ?, ?)")
        .bind(p.id, report.date, p.quantity, `Warehouse On Hand report, ${PACK_WAREHOUSE}`, userId),
    ),
    db
      .prepare('INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(userId, dept.id, 'count', 'packaging material', null, JSON.stringify({ date: report.date, source: `Warehouse On Hand report, ${PACK_WAREHOUSE}`, items: plan })),
  ]);
  return plan.length;
}
