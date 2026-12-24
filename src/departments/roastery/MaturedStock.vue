<script setup lang="ts">
// Matured and unmatured roasted coffee: what is ready for the stores, what is still resting, and when each lot is ready.
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate } from '@/format';
import { canOpen } from '@/auth';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import { MATURING_DAYS } from '../../../worker/maturing';
import { daysText, useMaturing } from './useMaturing';
import type { Stock } from './types';

const { data, error } = useLoad(() => api<Stock>('/roastery/stock'));
const { mat, latest, roastedUnits, lots, split } = useMaturing(data);

const rows = computed(() => {
  const groups = new Map((data.value?.groups ?? []).filter((g) => g.kind === 'roasted').map((g) => [g.id, g]));
  return (data.value?.items ?? [])
    .filter((i) => i.active && groups.has(i.group_id))
    .map((i) => ({ ...i, group: groups.get(i.group_id)!.name, unit: groups.get(i.group_id)!.unit, count: latest.value.get(i.id)?.now, ...split(i.id) }));
});
const total = (unit: string, key: 'matured' | 'unmatured') => rows.value.filter((r) => r.unit === unit).reduce((s, r) => s + (r[key] ?? 0), 0);
const next = computed(() => [...lots.value].sort((a, b) => a.days_left - b.days_left)[0] ?? null);
const itemName = (id: number) => data.value?.items.find((i) => i.id === id)?.name ?? '';
const negative = 'The count is lower than the coffee still maturing. Check with the roastery whether the count includes unmatured beans.';
</script>

<template>
  <ErrorBox :error="error ?? mat.error.value" />
  <p class="mb-4 text-ink-2">Roasted coffee rests {{ MATURING_DAYS }} days before it goes to the stores. Unmatured comes from Production.</p>

  <template v-if="data && mat.data.value">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
      <StatCard label="Matured, ready for stores" :value="total('kg', 'matured')" unit="kg" :detail="`and ${fmt(total('pcs', 'matured'))} pieces`" />
      <StatCard label="Unmatured" :value="total('kg', 'unmatured')" unit="kg" :detail="`and ${fmt(total('pcs', 'unmatured'))} pieces`" />
      <StatCard label="Next lot ready in" :value="next?.days_left ?? null" :unit="next?.days_left === 1 ? 'day' : 'days'" :detail="next ? `${itemName(next.item_id)}, ${fmtDate(next.ready_on)}` : 'Nothing maturing'" />
    </div>

    <section class="card mb-6 overflow-x-auto">
      <h3 class="px-5 pt-4 pb-2 font-semibold">By item</h3>
      <table class="table min-w-[680px]">
        <thead><tr><th>Item</th><th>Last count</th><th class="num">Matured</th><th class="num">Unmatured</th><th>Next ready</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td>{{ r.name }}<p class="text-[13px] text-ink-3">{{ r.group }}</p></td>
            <td class="whitespace-nowrap text-ink-2">
              <template v-if="r.count">{{ fmt(r.count.quantity) }} {{ r.unit }}<p class="text-[13px] text-ink-3">{{ fmtDate(r.count.date) }}</p></template>
              <template v-else>Not counted</template>
            </td>
            <td class="num whitespace-nowrap font-medium" :class="r.matured != null && r.matured < 0 ? 'text-bad' : ''" :title="r.matured != null && r.matured < 0 ? negative : undefined">
              {{ r.matured == null ? '—' : fmt(r.matured) }} <span class="text-[13px] font-normal text-ink-3">{{ r.unit }}</span>
            </td>
            <td class="num whitespace-nowrap">{{ fmt(r.unmatured) }} <span class="text-[13px] text-ink-3">{{ r.unit }}</span></td>
            <td class="whitespace-nowrap text-ink-2">{{ r.next ? `in ${daysText(r.next.days_left)}` : '' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="px-5 pt-3 pb-4 text-[13px] text-ink-3">
        Matured is the last count plus roasting since, minus what is unmatured. Shipments to the stores since the count are not taken off.
      </p>
    </section>

    <section class="card">
      <h3 class="border-b border-line px-5 py-4 font-semibold">Unmatured lots</h3>
      <div v-if="lots.length" class="overflow-x-auto">
        <table class="table min-w-[640px]">
          <thead><tr><th>Item</th><th>Roasted</th><th class="num">Quantity</th><th>Ready for stores</th><th class="w-48">Days left</th></tr></thead>
          <tbody>
            <tr v-for="l in lots" :key="`${l.item_id}|${l.date}`">
              <td>{{ itemName(l.item_id) }}</td>
              <td class="whitespace-nowrap text-ink-2">{{ fmtDate(l.date) }}</td>
              <td class="num whitespace-nowrap">{{ fmt(l.quantity) }} <span class="text-[13px] text-ink-3">{{ roastedUnits.get(l.item_id) }}</span></td>
              <td class="whitespace-nowrap">{{ fmtDate(l.ready_on) }}</td>
              <td>
                <div class="flex items-center gap-3">
                  <div class="flex h-1.5 flex-1 gap-px overflow-hidden rounded-full" :aria-label="`${daysText(l.days_left)} left`">
                    <span v-for="n in MATURING_DAYS" :key="n" class="flex-1" :class="n <= MATURING_DAYS - l.days_left ? 'bg-good' : 'bg-raised'" />
                  </div>
                  <span class="w-14 text-right text-[13px] tabular-nums" :class="l.days_left <= 2 ? 'font-medium text-good' : 'text-ink-2'">{{ daysText(l.days_left) }}</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="px-5 py-4 text-ink-3">Nothing is maturing now. Production of linked products shows here for {{ MATURING_DAYS }} days.</p>
      <p v-if="mat.data.value.unlinked.length" class="border-t border-line px-5 py-3 text-[13px] text-ink-2">
        Not counted here, because they are not linked to a stock item: {{ mat.data.value.unlinked.join('; ') }}.
        <template v-if="canOpen('products')">Link them in <RouterLink to="/d/roastery/products" class="text-good hover:text-ink">Products</RouterLink>.</template>
      </p>
    </section>
  </template>
</template>
