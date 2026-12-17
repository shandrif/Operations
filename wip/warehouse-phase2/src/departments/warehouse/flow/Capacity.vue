<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, Settings2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDay, todayLocal, weekLabel } from '@/format';
import { weekStart } from '../../../../worker/roastery-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import NumCell from '../finance/NumCell.vue';
import Warehouses from './Warehouses.vue';
import { byRegion, capacityLines, capacityRow, capacityTotals, pct, type CapacityData } from './types';

const thisWeek = weekStart(todayLocal());
const week = ref(''); // blank: the API picks the latest week with stock entered
const { data, error, reload } = useLoad(() => api<CapacityData>(`/warehouse/flow/capacity${week.value ? `?week=${week.value}` : ''}`), [week]);
const shown = computed(() => data.value?.week ?? '');

const lines = computed(() => {
  if (!data.value) return [];
  const order = new Map(byRegion(data.value.warehouses).map((w, i) => [w.id, i]));
  return capacityLines(data.value)
    .sort((a, b) => order.get(a.warehouse.id)! - order.get(b.warehouse.id)!)
    .map((l) => ({ ...l, ...capacityRow(l.stock_pallets, l.capacity_pallets) }));
});
const totals = computed(() => capacityTotals(lines.value));
const firstOfRegion = (i: number) => i === 0 || lines.value[i - 1].warehouse.region !== lines.value[i].warehouse.region;
const regionSize = (region: string) => lines.value.filter((l) => l.warehouse.region === region).length;

// Bars run against 100% of capacity; anything over capacity shows red and fills the track.
const barWidth = (u: number | null) => `${Math.min(Math.max(u ?? 0, 0), 1) * 100}%`;
const over = (u: number | null) => u != null && u > 1;

const saveError = ref<string | null>(null);
async function save(warehouseId: number, stock: number | null) {
  saveError.value = null;
  try {
    await api(`/warehouse/flow/capacity/${shown.value}/${warehouseId}`, { method: 'PUT', body: { stock_pallets: stock } });
    reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}
const managing = ref(false);
</script>

<template>
  <ErrorBox :error="error ?? saveError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous week" :disabled="!shown" @click="week = addDays(shown, -7)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[220px] text-center font-medium tabular-nums">
        <template v-if="shown">{{ weekLabel(shown, true) }} · {{ fmtDay(shown) }} – {{ fmtDay(addDays(shown, 6)) }}</template>
        <template v-else>…</template>
      </p>
      <button class="btn btn-quiet btn-sm" aria-label="Next week" :disabled="!shown || shown >= thisWeek" @click="week = addDays(shown, 7)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <div class="flex items-center gap-3">
      <p class="text-ink-2">Enter the pallets in stock each week. Changes save when you leave a cell.</p>
      <button class="btn btn-quiet btn-sm" @click="managing = true"><Settings2 :size="16" :stroke-width="1.5" />Warehouses</button>
    </div>
  </div>

  <div v-if="data" class="card card-pad mb-4">
    <div class="flex flex-wrap items-end justify-between gap-6">
      <div>
        <p class="text-[13px] text-ink-2">Overall utilization</p>
        <p class="mt-2 text-[44px] leading-none font-medium tabular-nums">
          <template v-if="totals.utilisation == null">—</template>
          <template v-else><NumberTicker :value="totals.utilisation * 100" :decimal-places="1" :duration="700" /><span class="ml-1 text-xl text-ink-2">%</span></template>
        </p>
        <p class="mt-2 text-[13px] text-ink-3">{{ fmt(totals.stock_pallets) }} of {{ fmt(totals.capacity_pallets) }} pallets, {{ totals.counted }} of {{ lines.length }} warehouses entered</p>
      </div>
      <div class="text-right">
        <p class="text-[13px] text-ink-2">Spare pallets</p>
        <p class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="(totals.spare ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(totals.spare) }}</p>
      </div>
    </div>
    <div class="mt-6 grid gap-2.5">
      <div v-for="l in lines" :key="l.warehouse.id" class="grid grid-cols-[minmax(150px,220px)_1fr_64px] items-center gap-3 text-sm">
        <span class="truncate text-ink-2" :title="l.warehouse.name">{{ l.warehouse.name }}</span>
        <div class="relative h-2.5 rounded-full bg-raised" :aria-label="`${l.warehouse.name} ${pct(l.utilisation)}`">
          <div class="h-full rounded-full" :class="over(l.utilisation) ? 'bg-bad' : 'bg-teal'" :style="{ width: barWidth(l.utilisation) }" />
        </div>
        <span class="text-right tabular-nums" :class="over(l.utilisation) ? 'text-bad' : l.utilisation == null ? 'text-ink-3' : ''">{{ pct(l.utilisation) }}</span>
      </div>
    </div>
  </div>

  <div v-if="data" class="card overflow-x-auto">
    <table class="table min-w-[860px]">
      <thead>
        <tr>
          <th>Region</th><th>Warehouse</th><th class="text-right">Area (m²)</th><th class="text-right">Capacity (pallets)</th>
          <th class="text-right">Actual stock (pallets)</th><th class="text-right">Utilization</th><th class="text-right">Spare pallets</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(l, i) in lines" :key="l.warehouse.id">
          <td v-if="firstOfRegion(i)" :rowspan="regionSize(l.warehouse.region)" class="align-top pt-3 text-[13px] text-ink-2">{{ l.warehouse.region }}</td>
          <td>{{ l.warehouse.name }}</td>
          <td class="num">{{ fmt(l.area_m2) }}</td>
          <td class="num">{{ fmt(l.capacity_pallets) }}</td>
          <td class="w-[140px] px-1"><NumCell :value="l.stock_pallets" integer :label="`${l.warehouse.name} actual stock`" @save="save(l.warehouse.id, $event)" /></td>
          <td class="num" :class="over(l.utilisation) ? 'text-bad' : ''">{{ pct(l.utilisation) }}</td>
          <td class="num" :class="(l.spare ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(l.spare) }}</td>
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink font-semibold">
          <td colspan="2">Overall total</td>
          <td class="num">{{ fmt(totals.area_m2) }}</td>
          <td class="num">{{ fmt(totals.capacity_pallets) }}</td>
          <td class="num">{{ fmt(totals.stock_pallets) }}</td>
          <td class="num">{{ pct(totals.utilisation) }}</td>
          <td class="num" :class="(totals.spare ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(totals.spare) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-if="data" class="mt-3 text-[13px] text-ink-3">
    Spare pallets = capacity − stock, negative when over capacity. Totals count the warehouses with stock entered for the week.
    A week keeps the capacity a warehouse had when its stock was entered.
  </p>

  <Warehouses v-if="managing" @close="managing = false" @changed="reload" />
</template>
