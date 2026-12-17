export {
  DAYS_PER_MONTH,
  REGIONS,
  byRegion,
  capacityRow,
  capacityTotals,
  flowTotals,
  monthly,
  net,
  productivity,
  type FlowInput,
  type FlowTotals,
  type Productivity,
  type Staffing,
} from '../../../../worker/wh/flow-calc';
import type { FlowInput, Staffing } from '../../../../worker/wh/flow-calc';

export interface FlowWarehouse {
  id: number;
  name: string;
  region: string;
  sort_order: number;
  counts_mugs: number;
  ships: number;
  area_m2: number | null;
  capacity_pallets: number | null;
  in_capacity: number;
  in_flow: number;
}

export interface FlowRow extends FlowInput {
  month: string;
  cartons_pct: number | null;
  pallets_pct: number | null;
  note: string;
  updated_at: string;
}
export interface StaffingRow extends Staffing {
  month: string;
  cartons_pct_total: number | null;
  pallets_pct_total: number | null;
}
export interface InOutData { month: string; latest: string | null; months: string[]; warehouses: FlowWarehouse[]; rows: FlowRow[]; staffing: StaffingRow | null }

export interface CapacityRow { warehouse_id: number; stock_pallets: number; capacity_pallets: number | null; updated_at?: string }
export interface CapacityData { week: string; latest: string | null; weeks: string[]; warehouses: FlowWarehouse[]; rows: CapacityRow[] }

/** Until a month has staffing entered, these are the figures the sheet used (Nov 2026). */
export const DEFAULT_STAFFING: Staffing = { wh_workers: 18, helpers: 12, shift_hours: 8, receiving_hours: 4, picking_hours: 4, target_cph: 60 };

export const pct = (v: number | null | undefined, decimals = 1) =>
  v == null || !Number.isFinite(v) ? '—' : `${new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v * 100)}%`;

/** One warehouse's week: its stock and the capacity it is measured against (the week's copy, else the current master). */
export function capacityLines(d: CapacityData) {
  const byId = new Map(d.rows.map((r) => [r.warehouse_id, r]));
  return d.warehouses.map((w) => {
    const r = byId.get(w.id);
    return { warehouse: w, stock_pallets: r?.stock_pallets ?? null, capacity_pallets: r ? r.capacity_pallets : w.capacity_pallets, area_m2: w.area_m2 };
  });
}
