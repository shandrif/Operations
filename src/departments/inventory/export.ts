// Inventory Excel export: item status, stock on hand by item and warehouse, and the mug report by region.
import type { ExportSheet } from '@/excel';
import { engine, refresh } from './engine';
import { coverText, en, itemName } from './engine/labels';

export async function inventorySheets(): Promise<ExportSheet[]> {
  if (!engine.value) await refresh();
  const E = engine.value;
  if (!E) throw new Error('The inventory data could not be loaded.');
  const snap = String(E.SNAPD());
  const cat = (c: string) => en(E.CATN[c]) || c;
  const nu = (l: any, k: string) => +(l.nu?.[k] ?? 0) || null;

  const items: ExportSheet<any> = {
    name: 'Item status',
    columns: [
      { header: 'Code', value: (a) => a.i, width: 14 },
      { header: 'Item', value: (a) => itemName(E, a.n), width: 44 },
      { header: 'Category', value: (a) => cat(a.cat), width: 18 },
      { header: 'Unit', value: (a) => E.uomOf(a.i, a), width: 8 },
      { header: 'Status', value: (a) => en(E.ST[E.stOf(a)]), width: 22 },
      { header: 'Priority', value: (a) => E.tier(E.pts(a)), width: 9 },
      { header: 'Usable stock', value: (a) => +a.st || 0, format: '#,##0.##', width: 14 },
      { header: 'Daily use', value: (a) => (a.rate > 0 ? Math.round(a.rate * 10) / 10 : null), format: '#,##0.0', width: 11 },
      { header: 'Cover (days)', value: (a) => (a.cov == null || a.cov === Infinity ? coverText(a.cov) : Math.round(a.cov)), width: 12 },
      { header: 'Incoming', value: (a) => a.incQ || null, format: '#,##0', width: 12 },
      { header: 'Open PO qty', value: (a) => a.poQ || null, format: '#,##0', width: 12 },
      { header: 'Warehouses with stock', value: (a) => a.nWh, width: 10 },
    ],
    rows: [...E.ITEMS].sort((x: any, y: any) => E.pts(y) - E.pts(x) || x.i.localeCompare(y.i)),
  };

  const lines = [...E.LINES.map((l: any) => ({ ...l, k: '' })), ...E.HOLDL.map((l: any) => ({ ...l, k: 'Awaiting a decision (idle)' })), ...E.DISCL.map((l: any) => ({ ...l, k: 'Discontinued' }))];
  const soh: ExportSheet<any> = {
    name: `Stock on hand ${snap}`,
    columns: [
      { header: 'Warehouse', value: (l) => l.w, width: 20 },
      { header: 'Code', value: (l) => l.i, width: 14 },
      { header: 'Item', value: (l) => itemName(E, l.n), width: 44 },
      { header: 'Category', value: (l) => cat(l.cat), width: 18 },
      { header: 'Unit', value: (l) => l.u, width: 8 },
      { header: 'Usable', value: (l) => +l.st || 0, format: '#,##0.##', width: 12 },
      { header: 'Defective', value: (l) => nu(l, 'def'), format: '#,##0.##', width: 11 },
      { header: 'Expired', value: (l) => nu(l, 'exp'), format: '#,##0.##', width: 11 },
      { header: 'Stage', value: (l) => nu(l, 'stg'), format: '#,##0.##', width: 11 },
      { header: 'Slow / held', value: (l) => nu(l, 'slow'), format: '#,##0.##', width: 11 },
      { header: 'State', value: (l) => l.k, width: 24 },
    ],
    rows: lines.filter((l) => l.st || l.nu).sort((a, b) => a.i.localeCompare(b.i) || a.w.localeCompare(b.w)),
  };

  const W = E.mugSOH();
  const cols: [string, string][] = E.MGW.map((c: any) => [c[0], en(c[1])]);
  const mugRows = E.MGG.flatMap(([g, l]: [string, unknown]) =>
    Object.entries(E.MUGCAT as Record<string, any[]>)
      .filter(([, c]) => c[1] === g)
      .sort((x, y) => x[1][2] - y[1][2])
      .map(([i, c]) => ({ g: en(l), i, n: itemName(E, c[3] || E.IT[i]?.n || W[i]?.n || i), q: W[i]?.q ?? {}, t: W[i]?.t ?? 0 })),
  );
  const mugs: ExportSheet<any> = {
    name: 'Mugs',
    columns: [
      { header: 'Group', value: (r) => r.g, width: 30 },
      { header: 'Code', value: (r) => r.i, width: 14 },
      { header: 'Mug', value: (r) => r.n, width: 36 },
      ...cols.map(([k, label]) => ({ header: label, value: (r: any) => Math.round(r.q[k] ?? 0), format: '#,##0', width: 10 })),
      { header: 'Total', value: (r) => Math.round(r.t), format: '#,##0', width: 12 },
    ],
    rows: mugRows,
  };
  return [items, soh, mugs];
}
