// Dead stock formulas, copied from the Warehouse workbook's 'Dead Stock' sheet. Shared by the API and the screens.
// Only inputs are stored; recoverable value, percentages, line values, subtotals and the check cell are worked out
// here. A missing input or a zero divisor gives an empty figure, not the sheet's IFERROR 0.

/** The headline figures typed in each month (the sheet's KPI block N27:O36). */
export interface DeadStockMonth {
  month: string;
  total_value: number | null; // Total dead stock, SAR
  value_at_risk: number | null; // SAR
  write_off: number | null; // SAR
  stock_lines: number | null;
  pallets: number | null; // dead stock pallets
  pallets_freed: number | null; // pallets freed by the write-off
  pending_disposal: number | null; // items pending disposal approval
  written_off_done: number | null; // written off, completed, SAR
  note: string;
}

export const MONTH_FIELDS = [
  'total_value',
  'value_at_risk',
  'write_off',
  'stock_lines',
  'pallets',
  'pallets_freed',
  'pending_disposal',
  'written_off_done',
] as const;
export type MonthField = (typeof MONTH_FIELDS)[number];
export const INTEGER_FIELDS: readonly MonthField[] = ['stock_lines', 'pending_disposal'];

export const FIELD_LABELS: Record<MonthField, string> = {
  total_value: 'Total dead stock (SAR)',
  value_at_risk: 'Value at risk (SAR)',
  write_off: 'Write-off (SAR)',
  stock_lines: 'Stock lines',
  pallets: 'Dead stock pallets',
  pallets_freed: 'Pallets freed (write-off)',
  pending_disposal: 'Items pending disposal approval',
  written_off_done: 'Written off, completed (SAR)',
};

/** The recovery list's groups, in the sheet's order. */
export const GROUPS = [
  { key: 'return_sell', label: 'Return to supplier / Sell' },
  { key: 'transfer', label: 'Transfer & consumption' },
  { key: 'internal', label: 'Head office / Roastery use' },
  { key: 'expected', label: 'Expected consumption (from disposal items)' },
] as const;
export type Group = (typeof GROUPS)[number]['key'];

export const BASES = [
  { key: 'full', label: 'Full stock' },
  { key: 'expected', label: 'Expected consumption' },
] as const;
export type Basis = (typeof BASES)[number]['key'];

export const STATUSES = [
  { key: 'pending', label: 'Pending' },
  { key: 'done', label: 'Done' },
  { key: 'written_off', label: 'Written off' },
] as const;
export type Status = (typeof STATUSES)[number]['key'];

export const emptyMonth = (month: string): DeadStockMonth => ({
  month,
  total_value: null,
  value_at_risk: null,
  write_off: null,
  stock_lines: null,
  pallets: null,
  pallets_freed: null,
  pending_disposal: null,
  written_off_done: null,
  note: '',
});

export function prevMonth(month: string) {
  const [y, mo] = month.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

type N = number | null | undefined;
const div = (a: N, b: N) => (a == null || b == null || b === 0 ? null : a / b);

/** The four cards and the KPI block's worked-out figures. */
export function monthSummary(m: DeadStockMonth) {
  const recoverable = m.total_value != null && m.write_off != null ? m.total_value - m.write_off : null;
  return {
    /** O30 = total − write-off ('Recoverable or consumable'). */
    recoverable,
    /** F5 = value at risk ÷ total. */
    at_risk_pct: div(m.value_at_risk, m.total_value),
    /** J5 = recoverable ÷ total. */
    recoverable_pct: div(recoverable, m.total_value),
    /** N5 = write-off ÷ total. */
    write_off_pct: div(m.write_off, m.total_value),
    /** O34 = pallets freed ÷ dead stock pallets ('% of dead-stock space'). */
    space_freed_pct: div(m.pallets_freed, m.pallets),
  };
}
export type MonthSummary = ReturnType<typeof monthSummary>;

export interface ActionLine { group: Group; qty: number; unit_price: number; status: Status }

/** Recoverable value = qty × unit price (J41 = H41*I41). */
export const lineValue = (l: { qty: number; unit_price: number }) => l.qty * l.unit_price;

/** Group subtotals (H40/J40 …) and the 'Total recoverable' row (H64/J64), plus the value by status. */
export function actionTotals(lines: ActionLine[]) {
  const groups = GROUPS.map((g) => ({ group: g.key as Group, label: g.label as string, lines: 0, qty: 0, value: 0 }));
  const by_status: Record<Status, number> = { pending: 0, done: 0, written_off: 0 };
  for (const l of lines) {
    const g = groups.find((x) => x.group === l.group);
    if (!g) continue;
    const v = lineValue(l);
    g.lines++;
    g.qty += l.qty;
    g.value += v;
    by_status[l.status] = (by_status[l.status] ?? 0) + v;
  }
  return { groups, qty: groups.reduce((a, g) => a + g.qty, 0), value: groups.reduce((a, g) => a + g.value, 0), by_status };
}

/** The sheet's check cell J65 = ROUND(list total − recoverable, 0). 0 means the list explains the recoverable figure. */
export const reconciliation = (listTotal: number, recoverable: N) => (recoverable == null ? null : Math.round(listTotal - recoverable));

/** Expiry buckets added up, and how far that is from value at risk (the sheet does not check this). */
export function bucketCheck(buckets: { value: number | null }[], valueAtRisk: N) {
  const vals = buckets.map((b) => b.value).filter((v): v is number => v != null);
  const total = vals.reduce((a, b) => a + b, 0);
  return { total, gap: vals.length && valueAtRisk != null ? Math.round(total - valueAtRisk) : null };
}
