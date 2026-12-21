// Inventory Excel export: stock on hand by item and warehouse, and the mug report by region.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { CATEGORIES, MUG_COLS, SUB_CLASS_LABEL, type MugRow } from '../../../worker/inventory-calc';
import { englishName, type StockData } from './stock';

type L = StockData['lines'][number];

export async function inventorySheets(): Promise<ExportSheet[]> {
  const d = await api<StockData>('/inventory/stock');
  const date = d.upload?.stock_date ?? '';
  const nu = (l: L, k: keyof typeof SUB_CLASS_LABEL) => l.nu?.[k] || null;
  const soh: ExportSheet<L> = {
    name: `Stock on hand ${date}`.trim(),
    columns: [
      { header: 'Warehouse', value: (l) => l.w, width: 20 },
      { header: 'Code', value: (l) => l.i, width: 14 },
      { header: 'Item', value: (l) => englishName(l.n), width: 44 },
      { header: 'Category', value: (l) => CATEGORIES[l.cat] ?? l.cat, width: 18 },
      { header: 'Unit', value: (l) => l.u, width: 8 },
      { header: 'Usable', value: (l) => l.st, format: '#,##0.##', width: 12 },
      ...(['def', 'exp', 'stg', 'slow'] as const).map((k) => ({ header: SUB_CLASS_LABEL[k], value: (l: L) => nu(l, k), format: '#,##0.##', width: 12 })),
    ],
    rows: d.lines.filter((l) => l.st || l.nu).sort((a, b) => a.i.localeCompare(b.i) || a.w.localeCompare(b.w)),
  };
  const mugRows = d.mugs.groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.label })));
  const mugs: ExportSheet<MugRow & { group: string }> = {
    name: 'Mugs',
    columns: [
      { header: 'Group', value: (r) => r.group, width: 30 },
      { header: 'Code', value: (r) => r.i, width: 14 },
      { header: 'Mug', value: (r) => englishName(r.name), width: 36 },
      ...MUG_COLS.map(([k, label]) => ({ header: label, value: (r: MugRow) => r.q[k] ?? 0, format: '#,##0', width: 10 })),
      { header: 'Total', value: (r) => r.t, format: '#,##0', width: 12 },
    ],
    rows: mugRows,
  };
  return [soh, mugs];
}
