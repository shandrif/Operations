import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { NONE } from './types';

/** Search text and a buyer filter over a report's rows; the buyer can come from the address (?buyer=). */
export function useFilter<T extends { buyer: string }>(rows: () => T[], text: (r: T) => string) {
  const search = ref('');
  const buyer = ref(String(useRoute().query.buyer ?? ''));
  const buyers = computed(() => [...new Set(rows().map((r) => r.buyer))].sort((a, b) => a.localeCompare(b)));
  const shown = computed(() => {
    const q = search.value.trim().toLowerCase();
    return rows().filter((r) => (!buyer.value || (r.buyer || NONE) === buyer.value) && (!q || text(r).toLowerCase().includes(q)));
  });
  return { search, buyer, buyers, shown };
}
