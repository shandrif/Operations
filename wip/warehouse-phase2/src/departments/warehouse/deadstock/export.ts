// Dead stock export, in the layout of the workbook's 'Dead Stock' sheet: the KPI block with the cards' percentages,
// the expiry buckets, and the recoverable stock list with group subtotals, the total and the check row.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { BASES, FIELD_LABELS, MONTH_FIELDS, STATUSES, actionTotals, asLine, bucketCheck, emptyMonth, lineValue, monthSummary, reconciliation, type DeadStockData } from './types';

const SAR = '#,##0';
const SAR2 = '#,##0.00';
const PCT = '0%';

export async function sheets(month: string): Promise<ExportSheet[]> {
  const d = await api<DeadStockData>(`/warehouse/deadstock?month=${month}`);
  const m = d.summary ?? emptyMonth(month);
  const s = monthSummary(m);
  const t = actionTotals(d.actions.map(asLine));
  const b = bucketCheck(d.buckets, m.value_at_risk);
  const fieldFormat = (f: string) => (f === 'stock_lines' || f === 'pending_disposal' ? '0' : f.startsWith('pallets') ? '#,##0.00' : SAR);

  // ---- KPI block (N26:O36) and the cards' percentages
  type K = [string, number | null, string];
  const kpis: K[] = [
    ...MONTH_FIELDS.slice(0, 3).map<K>((f) => [FIELD_LABELS[f], m[f], fieldFormat(f)]),
    ['Recoverable or consumable (SAR)', s.recoverable, SAR],
    ...MONTH_FIELDS.slice(3, 6).map<K>((f) => [FIELD_LABELS[f], m[f], fieldFormat(f)]),
    ['% of dead-stock space freed', s.space_freed_pct, '0.0%'],
    ...MONTH_FIELDS.slice(6).map<K>((f) => [FIELD_LABELS[f], m[f], fieldFormat(f)]),
    ['Value at risk, % of total value', s.at_risk_pct, PCT],
    ['Recoverable, % of total dead stock', s.recoverable_pct, PCT],
    ['Write-off, % of total dead stock', s.write_off_pct, PCT],
  ];
  if (m.note) kpis.push(['Note', null, m.note]);
  const kpiSheet: ExportSheet<K> = {
    name: 'Dead stock',
    rows: kpis,
    columns: [
      { header: 'KPI (SAR / pallets)', value: (r) => r[0], width: 40 },
      { header: 'Value', value: (r) => (r[0] === 'Note' ? r[2] : r[1]), format: (r) => (r[0] === 'Note' ? undefined : r[2]), width: 20 },
    ],
  };

  // ---- Expiry buckets (J26:M31), with their total
  type B = { label: string; value: number | null; from: number | null; to: number | null };
  const brows: B[] = d.buckets.map((x) => ({ label: x.label, value: x.value, from: x.from_days, to: x.to_days }));
  if (brows.length) brows.push({ label: 'Total', value: b.total, from: null, to: null });
  const bucketSheet: ExportSheet<B> = {
    name: 'Expiry buckets',
    rows: brows,
    columns: [
      { header: 'Expiry bucket', value: (r) => r.label, width: 20 },
      { header: 'Value at risk (SAR)', value: (r) => r.value, format: SAR, width: 20 },
      { header: 'From (days)', value: (r) => r.from, format: '0', width: 12 },
      { header: 'To (days)', value: (r) => r.to, format: '0', width: 12 },
    ],
  };

  // ---- Recoverable stock list (B39:K65): group header rows with subtotals, lines, total, check
  type L = { item: string; action?: string; qty: number | null; price?: number; value: number | null; basis?: string; status?: string; note?: string };
  const basis = Object.fromEntries(BASES.map((x) => [x.key, x.label]));
  const status = Object.fromEntries(STATUSES.map((x) => [x.key, x.label]));
  const lrows: L[] = [];
  for (const g of t.groups) {
    const rows = d.actions.filter((a) => a.grp === g.group);
    if (!rows.length) continue;
    lrows.push({ item: g.label, qty: g.qty, value: g.value });
    for (const a of rows)
      lrows.push({ item: a.item, action: a.action, qty: a.qty, price: a.unit_price, value: lineValue(a), basis: basis[a.basis], status: status[a.status], note: a.note });
  }
  if (lrows.length) {
    lrows.push({ item: 'Total recoverable', qty: t.qty, value: t.value });
    lrows.push({ item: 'Check: total less recoverable figure', qty: null, value: reconciliation(t.value, s.recoverable) });
  }
  const listSheet: ExportSheet<L> = {
    name: 'Recoverable stock',
    rows: lrows,
    columns: [
      { header: 'Item name', value: (r) => r.item, width: 48 },
      { header: 'Recommended action', value: (r) => r.action ?? '', width: 44 },
      { header: 'Qty', value: (r) => r.qty, format: '#,##0.##', width: 12 },
      { header: 'Unit price', value: (r) => r.price ?? null, format: '#,##0.00#', width: 12 },
      { header: 'Recoverable value (SAR)', value: (r) => r.value, format: SAR2, width: 22 },
      { header: 'Basis', value: (r) => r.basis ?? '', width: 22 },
      { header: 'Status', value: (r) => r.status ?? '', width: 12 },
      { header: 'Note', value: (r) => r.note ?? '', width: 40 },
    ],
  };
  return [kpiSheet, bucketSheet, listSheet];
}
