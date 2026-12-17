// Matured and unmatured roasted stock, shared by the Stock on hand and Matured stock tabs.
// Roasted coffee rests 14 days before it goes to the stores; production of linked products counts as unmatured until then.
import { computed, type Ref } from 'vue';
import { api } from '@/api';
import { useLoad } from '@/load';
import { todayLocal } from '@/format';
import { maturingLots, maturingStock, producedAfter } from '../../../worker/maturing';
import { latestLevels, type Maturing, type Stock } from './types';

export function useMaturing(stock: Ref<Stock | null>) {
  const mat = useLoad(() => api<Maturing>(`/roastery/maturing?today=${todayLocal()}`));
  const latest = computed(() => latestLevels(stock.value?.levels ?? []));
  const roastedUnits = computed(() => {
    const units = new Map((stock.value?.groups ?? []).filter((g) => g.kind === 'roasted').map((g) => [g.id, g.unit as string]));
    return new Map((stock.value?.items ?? []).filter((i) => units.has(i.group_id)).map((i) => [i.id, units.get(i.group_id)!]));
  });
  const lots = computed(() => {
    const m = mat.data.value;
    if (!m || !stock.value) return [];
    return maturingLots(m.products, m.production, roastedUnits.value, m.today);
  });
  const split = (itemId: number) => {
    const count = latest.value.get(itemId)?.now;
    const m = mat.data.value;
    const since = count && m ? producedAfter(m.products, m.production, roastedUnits.value, itemId, count.date) : 0;
    return maturingStock(lots.value.filter((l) => l.item_id === itemId), count, since);
  };
  return { mat, latest, roastedUnits, lots, split };
}

export const daysText = (n: number) => (n === 1 ? '1 day' : `${n} days`);
