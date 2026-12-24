// B2B figures that come from the Warehouse department's uploads: pieces sold in a month (B2B sales report, returns
// taken off) and stock on hand now (On Hand report, usable stock in all warehouses).
import { latestOnHand, usableStock, type OnHandRow } from './wh-stock';

/** The start of a saved sales line: date, customer, item name, quantity (below zero for a return). */
export type SalesLine = [string, string, string, number, ...unknown[]];
interface Item { id: number; code: string; old_code: string | null; name: string; b2b: number }

export interface B2BWarehouse {
  /** Pieces sold by product id; null when the Warehouse has no sales for the month. */
  sold: Record<number, number> | null;
  /** Last day with sales in the month's figures. */
  sold_to: string | null;
  /** Coffee in the sales report that matched no item. */
  unmatched: { name: string; quantity: number }[];
  /** Usable stock by product id: the current month only, as the report holds only the latest stock. */
  soh: Record<number, number> | null;
  soh_date: string | null;
}

const nameKey = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const COFFEE = /coffee|beans|drip|ufo/i;

/**
 * Sold per B2B item. The sales report has names, not codes: a line is matched by a code written in front of its name,
 * then by our name for the item, then by the Warehouse's name for it in the On Hand report.
 */
export function b2bSold(products: Item[], onHand: OnHandRow[], lines: SalesLine[]) {
  const byName = new Map<string, string>();
  const byCode = new Map<string, string>();
  for (const p of products) {
    byName.set(nameKey(p.name), p.code);
    byCode.set(p.code, p.code);
    if (p.old_code) byCode.set(p.old_code, p.code);
  }
  for (const [, code, , name] of onHand) if (!byName.has(nameKey(name))) byName.set(nameKey(name), code);

  const total = new Map<string, number>();
  const missed = new Map<string, number>();
  for (const [, , name, quantity] of lines) {
    const q = Number(quantity) || 0;
    if (!q) continue;
    const text = String(name ?? '').trim();
    const front = text.match(/^\[?([A-Z]{2}\d{8}|\d{7})\b/i)?.[1].toUpperCase();
    const code = (front && (byCode.get(front) ?? front)) || byName.get(nameKey(text));
    if (code) total.set(code, (total.get(code) ?? 0) + q);
    else if (COFFEE.test(text)) missed.set(text, (missed.get(text) ?? 0) + q);
  }
  return {
    sold: Object.fromEntries(products.filter((p) => p.b2b).map((p) => [p.id, total.get(p.code) ?? 0])) as Record<number, number>,
    unmatched: [...missed].map(([name, quantity]) => ({ name, quantity })),
  };
}

export async function b2bWarehouse(db: D1Database, products: Item[], month: string, thisMonth: string): Promise<B2BWarehouse> {
  const [report, sales] = await Promise.all([
    latestOnHand(db),
    db.prepare("SELECT data FROM inv_docs WHERE col = 'up' AND id = ?").bind(`sales-${month}`).first<{ data: string }>(),
  ]);
  const lines = sales ? ((JSON.parse(sales.data) as { rows?: SalesLine[] }).rows ?? []) : [];
  const { sold, unmatched } = b2bSold(products, report?.rows ?? [], lines);
  const stock = report && month === thisMonth ? usableStock(report.rows, report.overrides) : null;
  return {
    sold: lines.length ? sold : null,
    sold_to: lines.reduce<string | null>((last, l) => (!last || l[0] > last ? l[0] : last), null),
    unmatched,
    soh: stock && Object.fromEntries(products.filter((p) => p.b2b).map((p) => [p.id, stock.get(p.code) ?? 0])),
    soh_date: stock ? report!.date : null,
  };
}
