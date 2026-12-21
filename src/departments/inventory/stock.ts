// Stock on hand, loaded once and shared by the Inventory tabs; Refresh loads it again.
import { ref, type Ref } from 'vue';
import { api } from '@/api';
import { useLoad } from '@/load';
import type { Line, MugRow } from '../../../worker/inventory-calc';

export interface Upload {
  id: number;
  stock_date: string;
  file_name: string;
  line_count: number;
  skipped: number;
  uploaded_by_name: string | null;
  uploaded_at: string;
}
export interface StockData {
  upload: Upload | null;
  lines: (Line & { mug: boolean })[];
  mugs: { groups: { key: string; label: string; rows: MugRow[] }[]; cols: Record<string, number>; total: number };
}

let state: (ReturnType<typeof useLoad<StockData>> & { checked: Ref<Date | null> }) | null = null;

/** A screen passes fresh to load the latest stock again when it opens; the refresh bar shares what it loaded. */
export function useStock(fresh = false) {
  if (state && fresh) state.reload();
  if (!state) {
    const checked = ref<Date | null>(null);
    const load = useLoad(async () => {
      const d = await api<StockData>('/inventory/stock');
      checked.value = new Date();
      return d;
    });
    state = { ...load, checked };
  }
  return state;
}

/** Some Oracle names are "English / Arabic"; the app shows the English part. */
export function englishName(n: string) {
  const s = String(n ?? '');
  if (!/[\u0600-\u06FF]/.test(s)) return s;
  const parts = s.split(/\s*\/\s*/).filter((p) => p && !/[\u0600-\u06FF]/.test(p));
  return parts.join(' / ').trim() || s;
}

/** "21 Dec, 08:51" for a UTC "YYYY-MM-DD HH:MM:SS" from the database, in the viewer's time. */
export function fmtStamp(s: string | null | undefined) {
  if (!s) return '—';
  const d = new Date(`${s.replace(' ', 'T')}Z`);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
