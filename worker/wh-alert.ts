import { fail } from './lib';

// The warehouse alert the browser sends after an On Hand upload: the Warehouse engine (which runs in the browser)
// lists the items near stockout and the high-priority ones; the server checks the list and emails it.

export interface WhAlertItem {
  code: string;
  name: string;
  unit: string;
  stock: number;
  cover: number | null;
  min: number | null;
  near: boolean;
  priority: string;
  status: string;
}

const MAX_ITEMS = 300;
const txt = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function cleanAlert(b: Record<string, unknown>) {
  const date = String(b.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, 'The report date is missing.');
  if (!Array.isArray(b.items)) fail(400, 'The item list is missing.');
  const items: WhAlertItem[] = (b.items as Record<string, unknown>[])
    .slice(0, MAX_ITEMS)
    .filter((x) => x && txt(x.code, 40))
    .map((x) => ({
      code: txt(x.code, 40),
      name: txt(x.name, 200),
      unit: txt(x.unit, 20),
      stock: numOrNull(x.stock) ?? 0,
      cover: numOrNull(x.cover),
      min: numOrNull(x.min),
      near: !!x.near,
      priority: txt(x.priority, 4),
      status: txt(x.status, 40),
    }));
  return { date, items };
}

/** One email per report and list: uploading the same report again sends nothing new. */
export async function whAlertKey(date: string, items: WhAlertItem[]) {
  const sig = items.map((i) => `${i.code}:${i.near ? 1 : 0}`).sort().join(',');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sig));
  return `wh:${date}:${[...new Uint8Array(h)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
