import type { Group } from '../../../worker/roast-calc';
import type { AuditEntry } from '@/api';
import type { MaturingProduct, ProductionRow } from '../../../worker/maturing';

export interface Product {
  id: number;
  code: string;
  old_code: string | null;
  name: string;
  unit: 'kg' | 'pcs' | 'L';
  kg_per_unit: number | null;
  active: number;
  sort_order: number;
  /** The roasted stock item this product fills, for the 14-day maturing count. */
  stock_item_id: number | null;
  /** Shown in the B2B tab (required against completed each month). */
  b2b: number;
}
export interface Entry { date: string; product_id: number; quantity: number }
export interface DayInfo { date: string; day_off: number; note: string }
export interface Production { month: string; days: string[]; entries: Entry[]; day_info: DayInfo[] }

export interface StockGroup { id: number; kind: 'green' | 'roasted'; name: string; unit: 'kg' | 'pcs'; monthly_target: number | null; sort_order: number }
export interface StockItem { id: number; group_id: number; name: string; note: string; active: number; sort_order: number }
export interface StockLevel { item_id: number; date: string; quantity: number }
export interface Stock { groups: StockGroup[]; items: StockItem[]; levels: StockLevel[] }

export interface Order {
  id: number;
  group_id: number | null;
  group_name: string | null;
  description: string;
  supplier: string;
  containers: number | null;
  eta: string | null;
  status: 'ordered' | 'on_the_way' | 'arrived' | 'cancelled';
  note: string;
}
export const STATUS_LABEL: Record<Order['status'], string> = {
  ordered: 'Ordered',
  on_the_way: 'On the way',
  arrived: 'Arrived',
  cancelled: 'Cancelled',
};

export interface Week {
  week_start: string;
  output_tons: number;
  weekly_tons?: number | null;
  planned_tons?: number | null;
  rejected_batches?: number | null;
  note?: string;
}

/** Everything in one week (Sunday to Saturday), for the weekly export. */
export interface WeekReport {
  week: Week;
  days: string[];
  entries: Entry[];
  day_info: DayInfo[];
  stock: { groups: StockGroup[]; items: StockItem[]; counts: StockLevel[]; before: StockLevel[]; at_end: StockLevel[] };
  orders: Order[];
  activity: AuditEntry[];
}

export interface Summary {
  today: string;
  month_tons: number;
  last_month_tons: number;
  last_month_to: string;
  products: { id: number; name: string; code: string; unit: string; kg_per_unit: number | null; quantity: number }[];
  last_entry: string | null;
  weeks: Week[];
}

/** Low stock: under this many days on hand. */
export const LOW_DAYS = 7;

export const daysOnHand = (qty: number, target: number | null) => (target ? (qty / target) * 30 : null);
export const tons = (qty: number, kgPerUnit: number | null) => (kgPerUnit ? (qty * kgPerUnit) / 1000 : 0);
export const utilisation = (w: number | null | undefined, p: number | null | undefined) => (w == null || !p ? null : (w / p) * 100);

/** Latest and previous count per item. */
export function latestLevels(levels: StockLevel[]) {
  const m = new Map<number, { now: StockLevel; before?: StockLevel }>();
  for (const l of levels) {
    const cur = m.get(l.item_id);
    if (!cur) m.set(l.item_id, { now: l });
    else if (!cur.before) cur.before = l;
  }
  return m;
}

/** Product names are long ERP names; this shortens the common prefix for tables. */
export const shortName = (n: string) =>
  n.replace(/^Roasted Coffee Beans\s*/i, '').replace(/^Roasted coffee\s*/i, '').replace(/^Roasted\s+/i, '').replace(/^\(([^()]*)\)\s*/, '$1 ').trim() || n;

// ---------- roasting batches ----------
export interface RoastMachine { id: number; name: string; batch_capacity_kg: number | null; minutes_per_batch: number | null; staff: number | null; active: number; sort_order: number; note: string }
export interface RoastBlend { id: number; name: string; grp: Group; green_kg: number; roasted_kg: number; machine_id: number | null; active: number; sort_order: number }
export interface RoastDayRow { date: string; rejection_kg: number | null; note: string; updated_at: string; updated_by_name: string | null }
export interface RoastLineRow { date: string; blend_id: number; batches: number; green_per_batch: number; roasted_per_batch: number; minutes: number | null; staff: number | null }
export interface RoastData { from: string; to: string; machines: RoastMachine[]; blends: RoastBlend[]; days: RoastDayRow[]; lines: RoastLineRow[] }

// ---------- maturing ----------
export interface Maturing { today: string; days: number; products: (MaturingProduct & { name: string })[]; production: ProductionRow[]; unlinked: string[] }

// ---------- packaging ----------
export interface PackingLineRow { id: number; date: string; seq: number; product_id: number; quantity: number; roast_date: string | null; note: string }
export interface PackingData { from: string; to: string; lines: PackingLineRow[]; days: { date: string; updated_at: string }[] }
export interface PackMaterial { id: number; name: string; unit: string; low_level: number | null; active: number; sort_order: number; note: string }
export interface PackMove { id: number; material_id: number; date: string; kind: 'received' | 'count'; quantity: number; note: string; created_at: string; created_by_name: string | null }
export interface PackMaterialsData { materials: PackMaterial[]; moves: PackMove[] }

// ---------- green bean samples ----------
export interface GreenSample {
  id: number;
  origin: string;
  supplier: string;
  lot: string;
  process: string;
  grade: string;
  received_date: string | null;
  bean_status: string;
  result: 'pending' | 'approved' | 'not_approved';
  cupping_score: number | null;
  qty_g: number | null; // grams of the sample, 0 to 1,000
  note: string;
  sheet_key: string | null;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
}
export const RESULT_LABEL: Record<GreenSample['result'], string> = { pending: 'Pending', approved: 'Approved', not_approved: 'Not approved' };

export interface MaintJob {
  id: number;
  machine: string;
  job: string;
  planned_date: string;
  started_at: string | null; // YYYY-MM-DDTHH:MM, Saudi time
  ended_at: string | null;
  done_by: string;
  note: string;
  created_by_name: string | null;
}
export interface Downtime {
  id: number;
  machine: string;
  down_at: string;
  up_at: string | null;
  reason: string;
  fix: string;
  note: string;
  created_by_name: string | null;
}
export interface MaintenanceData { jobs: MaintJob[]; downtime: Downtime[]; machines: string[] }

export interface B2BData {
  month: string;
  products: { id: number; code: string; name: string; unit: 'kg' | 'pcs' | 'L'; b2b: number; active: number }[];
  lines: { product_id: number; required: number | null; completed: number | null; updated_at: string }[];
}

export interface OvertimeLine { id: number; name: string; employee_id: string; date: string; hours: number; reason: string; created_by_name: string | null }
export interface OvertimeData { month: string; lines: OvertimeLine[]; people: { name: string; employee_id: string }[] }
export interface GasTank { id: number; name: string; low_pct: number | null; active: number; sort_order: number }
export interface GasReadingRow { id: number; tank_id: number; date: string; pct: number; note: string; created_by_name: string | null }
export interface GasData { tanks: GasTank[]; readings: GasReadingRow[] }
