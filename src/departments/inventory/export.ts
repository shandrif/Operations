// Inventory Excel export: item status, stock on hand by item and warehouse, and the mug report by region.
import type { ExportSheet } from '@/excel';
import { engine, refresh } from './engine';
import { coverText, en, itemName } from './engine/labels';
import { alertItems, type AlertItem } from './engine/alerts';
import { fmt } from '@/format';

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

export interface WarehouseWeekly {
  asOf: string;
  tiles: { label: string; value: number | null; unit: string; detail: string; bad?: boolean }[];
  priority: AlertItem[];
  notes: { tone: 'bad' | 'neutral' | 'good'; text: string }[];
}

/** The warehouse's figures for the weekly report: the home screen's tiles and the alert email's priority list. */
export async function warehouseWeekly(): Promise<WarehouseWeekly> {
  if (!engine.value) await refresh();
  const E = engine.value;
  if (!E) throw new Error('The warehouse data could not be loaded.');
  const its = E.scopeItems() as any[];
  const cnt = (f: (a: any) => boolean) => its.filter(f).length;
  const so = cnt((a) => a.so), ov = cnt((a) => a.ov), slow = cnt((a) => a.isA);
  const lots: any[] = [];
  its.forEach((a) => E.lotsOf(a).forEach((x: any) => lots.push(x)));
  const expiring = lots.filter((x) => { const b = E.exBand(x); return b && ['x', 'r', 'o'].includes(b[0]); }).length;
  const SO = E.store.cost ? E.stockVal().get(E.WHF) : null;
  const T: number = SO?.T ?? 0;
  const priority = alertItems(E);
  const p1 = priority.filter((x) => x.priority === 'P1').length;
  const stale = (E.dataSources() as any[]).filter((x) => !x.hide && !x.na && x.stale);
  const tiles: WarehouseWeekly['tiles'] = [];
  if (SO) {
    const slowV: number = E.svSlow(SO);
    tiles.push(
      { label: 'Stock value', value: T, unit: 'SAR', detail: 'All warehouses' },
      { label: 'Healthy stock', value: T ? ((SO.st.ok || 0) / T) * 100 : null, unit: '%', detail: 'Share of value within limits' },
      { label: 'Tied-up capital', value: SO.exc, unit: 'SAR', detail: 'Value above maximum stock', bad: SO.exc > 0 },
      { label: 'Stagnant stock', value: slowV, unit: 'SAR', detail: `${T ? fmt((slowV / T) * 100, 1) : 0}% of value: idle, spoiling or expired`, bad: slowV > 0 },
    );
  }
  tiles.push(
    { label: 'Stockout risk', value: so, unit: 'items', detail: 'Cover below the minimum days', bad: so > 0 },
    { label: 'High priority', value: p1, unit: 'items', detail: 'P1 items with no decision yet', bad: p1 > 0 },
    { label: 'Overstock', value: ov, unit: 'items', detail: `Slow movers: ${fmt(slow)}` },
    { label: 'Expiry risk', value: expiring, unit: 'lots', detail: 'Expiring within 90 days', bad: expiring > 0 },
  );
  const notes: WarehouseWeekly['notes'] = [];
  if (p1) notes.push({ tone: 'bad', text: `${fmt(p1)} high-priority items need a decision` });
  if (so) notes.push({ tone: 'bad', text: `${fmt(so)} items are below their minimum cover` });
  if (expiring) notes.push({ tone: 'bad', text: `${fmt(expiring)} lots expire within 90 days` });
  if (stale.length) notes.push({ tone: 'neutral', text: `Not updated in over 2 days: ${stale.map((x) => `${en(x.n)} (last ${x.d})`).join(', ')}` });
  return { asOf: String(E.SNAPD()), tiles, priority, notes };
}

/** A compact Warehouse snapshot for the AI assistant: figures, notes, top priorities and items named in the question. */
export async function warehouseContext(question: string): Promise<string> {
  const w = await warehouseWeekly();
  const E = engine.value!;
  const line = (a: any) => {
    const cov = Number.isFinite(a.covInc) ? `${Math.round(a.covInc)} d cover` : 'no use recorded';
    return `${a.i} ${itemName(E, a.n)}: ${fmt(+a.st || 0)} ${a.u || ''} usable, ${cov}${a.incQ ? `, ${fmt(a.incQ)} incoming` : ''}, ${en(E.ST[E.stOf(a)])}, ${E.tier(E.pts(a))}`;
  };
  // Plurals match too: "mugs" finds items named MUG.
  const words = (question.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((x) => !STOP.has(x)) ?? []).map((x) => (x.length > 3 && x.endsWith('s') ? x.slice(0, -1) : x));
  const named = words.length
    ? (E.ITEMS as any[]).filter((a) => { const t = `${a.i} ${itemName(E, a.n)}`.toLowerCase(); return words.some((x) => t.includes(x)); }).slice(0, 25)
    : [];
  return [
    `Warehouse snapshot (On Hand report of ${w.asOf}, all warehouses):`,
    ...w.tiles.map((t) => `- ${t.label}: ${t.value == null ? '—' : fmt(t.value, t.unit === '%' ? 1 : 0)} ${t.unit} (${t.detail})`),
    ...w.notes.map((n) => `- ${n.text}`),
    `Top priority items (near stockout or P1 without a decision), ${w.priority.length} in all, highest first:`,
    ...w.priority.slice(0, 25).map((x) => `- ${x.code} ${x.name}: ${fmt(x.stock)} ${x.unit}, cover ${x.cover ?? '—'} d (min ${x.min ?? '—'}), ${x.priority}, ${x.status}`),
    ...mugLines(E),
    ...stagnantLines(E),
    ...(named.length ? ['Items matching the question:', ...named.map((a) => `- ${line(a)}`)] : []),
  ].join('\n');
}

/** Mug stock on hand (the Mugs screen): total, by group and by region. */
function mugLines(E: any) {
  const W = E.mugSOH();
  const unit = (i: string) => (E.IT[i] && E.uomOf(i, E.IT[i])) || W[i]?.u || 'pcs';
  const groups = E.MGG.map(([g, l]: [string, unknown]) => {
    const codes = Object.entries(E.MUGCAT as Record<string, any[]>).filter(([, c]) => c[1] === g).map(([i]) => i);
    return { l: en(l), n: codes.length, t: codes.reduce((s, i) => s + (W[i]?.t ?? 0), 0) };
  });
  const all = Object.keys(E.MUGCAT).filter((i) => E.MUGCAT[i][1]); // as the Mugs screen totals them: mugs in the daily report's groups
  const total = all.reduce((s, i) => s + (W[i]?.t ?? 0), 0);
  const regions = E.MGW.map((c: any) => `${en(c[1])} ${fmt(all.reduce((s, i) => s + (W[i]?.q[c[0]] ?? 0), 0))}`);
  return [
    `Mugs (stock on hand, Mugs screen): ${fmt(total)} ${unit(all[0] ?? '')} across ${all.length} mug items`,
    `- By group: ${groups.map((g: any) => `${g.l} ${fmt(g.t)} (${g.n} items)`).join('; ')}`,
    `- By region: ${regions.join('; ')}`,
  ];
}

/** Stagnant (dead) stock, as the Warehouse screens value it: idle, spoiled or expired quantity; the largest items first. */
function stagnantLines(E: any) {
  const V = E.store.cost ? E.stockVal() : null;
  if (!V) return ['Stagnant (dead) stock: needs the item unit cost file, not uploaded'];
  const SO = V.get(E.WHF);
  const by = new Map<string, { i: string; n: string; u: string; q: number; v: number }>();
  for (const r of V.rows(E.WHF) as any[]) {
    if (!(r.slowV > 0)) continue;
    const o = by.get(r.i) ?? { i: r.i, n: r.n, u: r.u, q: 0, v: 0 };
    o.q += r.slowQ;
    o.v += r.slowV;
    by.set(r.i, o);
  }
  const top = [...by.values()].sort((x, y) => y.v - x.v);
  const rs = SO.rs as { spoil: number; idle: number; exp: number };
  return [
    `Stagnant (dead) stock: ${fmt(E.svSlow(SO))} SAR in ${fmt(top.length)} items (idle ${fmt(rs.idle)} SAR, spoiled ${fmt(rs.spoil)} SAR, expired ${fmt(rs.exp)} SAR). Largest:`,
    ...top.slice(0, 15).map((x) => `- ${x.i} ${itemName(E, x.n)}: ${fmt(x.q)} ${x.u} stagnant, ${fmt(x.v)} SAR`),
  ];
}
const STOP = new Set(['the', 'and', 'for', 'how', 'what', 'which', 'who', 'are', 'is', 'our', 'have', 'many', 'much', 'stock', 'items', 'item', 'warehouse', 'week', 'this', 'last', 'next', 'with', 'from', 'that', 'does', 'did', 'can', 'will', 'should', 'there', 'any', 'all', 'show', 'give', 'tell', 'about', 'left', 'need', 'level', 'levels', 'status']);
