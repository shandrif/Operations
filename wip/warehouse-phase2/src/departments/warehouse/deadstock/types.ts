import type { Basis, DeadStockMonth, Group, Status } from '../../../../worker/wh/deadstock-calc';

export {
  BASES,
  FIELD_LABELS,
  GROUPS,
  INTEGER_FIELDS,
  MONTH_FIELDS,
  STATUSES,
  actionTotals,
  bucketCheck,
  emptyMonth,
  lineValue,
  monthSummary,
  prevMonth,
  reconciliation,
  type Basis,
  type DeadStockMonth,
  type Group,
  type MonthField,
  type Status,
} from '../../../../worker/wh/deadstock-calc';

export interface Bucket {
  id: number;
  month: string;
  label: string;
  from_days: number | null;
  to_days: number | null;
  value: number | null;
  sort_order: number;
}
export interface Action {
  id: number;
  month: string;
  grp: Group;
  item: string;
  action: string;
  qty: number;
  unit_price: number;
  basis: Basis;
  status: Status;
  note: string;
  sort_order: number;
}
export interface DeadStockData {
  month: string | null;
  months: string[];
  summary: (DeadStockMonth & { updated_at: string }) | null;
  buckets: Bucket[];
  actions: Action[];
}

/** An action line as the calc functions take it. */
export const asLine = (a: Action) => ({ group: a.grp, qty: a.qty, unit_price: a.unit_price, status: a.status });

export const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${Math.round(v * 100)}%`);
