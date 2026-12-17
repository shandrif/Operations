// Export of the 'Inventory Count ' sheet (the chosen month's count, qty and value per location, with the share and
// total rows) and the 'Items Classification' sheet (ranked by value with ABC class), plus value by count location.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { fmtMonth } from '@/format';
import { byValue, countTotals, lines, type CountData, type Line } from './types';

const N = '#,##0.00';
const Q = '#,##0.###';
const C = '#,##0.00###';
const P = '0.00%';

export async function sheets(month: string): Promise<ExportSheet[]> {
  const d = await api<CountData>(`/warehouse/inventory/count?month=${month}`);
  const all = lines(d.items);
  const t = countTotals(d.items, d.locations.length);
  const label = `${fmtMonth(month)} count`;

  // ---- Inventory Count: one row per item in code order, then the value (row 6) and share (row 5) rows
  type CRow = { kind: 'item'; l: Line } | { kind: 'value' | 'share' };
  const crows: CRow[] = [...all.map((l) => ({ kind: 'item' as const, l })), { kind: 'value' }, { kind: 'share' }];
  const count: ExportSheet<CRow> = {
    name: 'Inventory Count',
    rows: crows,
    columns: [
      { header: 'New SKU', value: (r) => (r.kind === 'item' ? r.l.code : r.kind === 'value' ? 'Stock value' : 'Share of value'), width: 14 },
      { header: 'Item name', value: (r) => (r.kind === 'item' ? r.l.name : label), width: 44 },
      { header: 'Unit', value: (r) => (r.kind === 'item' ? r.l.unit : null), width: 7 },
      { header: 'Average Cost', value: (r) => (r.kind === 'item' ? r.l.avg_cost : null), format: C, width: 12 },
      ...d.locations.flatMap((loc, k) => [
        { header: `Physical #WH ${loc.name}`, value: (r: CRow) => (r.kind === 'item' ? r.l.qty[k] : null), format: Q, width: 14 },
        {
          header: `Value ${loc.name}`,
          value: (r: CRow) => (r.kind === 'item' ? r.l.values[k] : r.kind === 'value' ? t.location_values[k] : t.shares[k]),
          format: (r: CRow) => (r.kind === 'share' ? P : N),
          width: 14,
        },
      ]),
      { header: 'Total Warehouse Stock', value: (r) => (r.kind === 'item' ? r.l.total_qty : null), format: Q, width: 14 },
      {
        header: 'Total value',
        value: (r) => (r.kind === 'item' ? r.l.value : r.kind === 'value' ? t.total : t.total ? 1 : null),
        format: (r) => (r.kind === 'share' ? P : N),
        width: 16,
      },
    ],
  };

  // ---- Items Classification: highest value first, then the grand total
  type ARow = Line | null;
  const ranked: ARow[] = [...[...all].sort(byValue), null];
  const abc: ExportSheet<ARow> = {
    name: 'Items Classification',
    rows: ranked,
    columns: [
      { header: 'Code', value: (r) => r?.code ?? 'Total', width: 14 },
      { header: 'Item Description', value: (r) => r?.name ?? label, width: 44 },
      { header: 'Unit', value: (r) => r?.unit ?? null, width: 7 },
      { header: 'Stock on Hand', value: (r) => r?.total_qty ?? null, format: Q, width: 14 },
      { header: 'Average Cost', value: (r) => r?.avg_cost ?? null, format: C, width: 12 },
      { header: 'Value', value: (r) => (r ? r.value : t.total), format: N, width: 16 },
      { header: 'Stock %', value: (r) => (r ? r.share : t.total ? 1 : null), format: P, width: 10 },
      { header: 'Cumulative', value: (r) => r?.cumulative ?? null, format: N, width: 16 },
      { header: 'Cumulative %', value: (r) => r?.cumulative_pct ?? null, format: P, width: 12 },
      { header: 'Classification', value: (r) => r?.cls ?? null, width: 12 },
    ],
  };

  // ---- Value by count location (reference: the six locations of the sheet)
  type LRow = { name: string; qty: number | null; value: number; share: number | null };
  const byLocation: ExportSheet<LRow> = {
    name: 'Stock by location',
    rows: [
      ...d.locations.map((l, k) => ({ name: l.name, qty: t.total_qty[k], value: t.location_values[k], share: t.shares[k] })),
      { name: 'Total', qty: null, value: t.total, share: t.total ? 1 : null },
    ],
    columns: [
      { header: 'Count location', value: (r) => r.name, width: 24 },
      { header: 'Stock value (SAR)', value: (r) => r.value, format: N, width: 18 },
      { header: 'Share of value', value: (r) => r.share, format: P, width: 14 },
    ],
  };

  return [count, abc, byLocation];
}
