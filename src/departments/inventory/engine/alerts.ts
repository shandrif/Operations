// The warehouse alert email's list: every item near stockout, and every high-priority (P1) item without a decision,
// as the "Start here — top priorities" list ranks them. All warehouses together; highest priority first.
import type { Engine } from './run';
import { en, itemName } from './labels';

export interface AlertItem {
  code: string;
  name: string;
  unit: string;
  stock: number;
  /** Days that stock + incoming covers; null when nothing is issued. */
  cover: number | null;
  /** The item's minimum cover in days. */
  min: number | null;
  near: boolean;
  priority: string;
  status: string;
}

export function alertItems(E: Engine): AlertItem[] {
  return (E.ITEMS as any[])
    .map((a) => ({ a, p: E.pts(a) as number }))
    .filter(({ a, p }) => a.so || (E.tier(p) === 'P1' && !E.decOf(a)))
    .sort((x, y) => y.p - x.p)
    .map(({ a, p }) => ({
      code: String(a.i),
      name: itemName(E, a.n),
      unit: a.u || '',
      stock: +a.st || 0,
      cover: Number.isFinite(a.covInc) ? Math.round(a.covInc * 10) / 10 : null,
      min: Number.isFinite(a.tso) ? a.tso : null,
      near: !!a.so,
      priority: E.tier(p),
      status: en(E.ST[E.stOf(a)]),
    }));
}
