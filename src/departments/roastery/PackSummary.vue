<script setup lang="ts">
// How much was packed, and for which product, over a week, a month or any dates.
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDay, fmtMonth, shiftMonth, todayLocal, weekday, weekLabel } from '@/format';
import { weekStart } from '../../../worker/roastery-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import { shortName, type PackingData, type Product } from './types';

const emit = defineEmits<{ 'open-day': [string] }>();

type Mode = 'week' | 'month' | 'range';
const mode = ref<Mode>('week');
const today = todayLocal();
const anchor = ref(today);
const range = ref({ from: addDays(today, -29), to: today });
const period = computed(() => {
  if (mode.value === 'week') {
    const from = weekStart(anchor.value);
    return { from, to: addDays(from, 6), label: weekLabel(from, true) };
  }
  if (mode.value === 'month') {
    const m = anchor.value.slice(0, 7);
    return { from: `${m}-01`, to: addDays(`${shiftMonth(m, 1)}-01`, -1), label: fmtMonth(m) };
  }
  return { ...range.value, label: '' };
});
function shift(by: number) {
  anchor.value = mode.value === 'week' ? addDays(anchor.value, 7 * by) : `${shiftMonth(anchor.value.slice(0, 7), by)}-01`;
}

const products = useLoad(() => api<{ products: Product[] }>('/roastery/products'));
const { data, error } = useLoad(
  () => (period.value.from && period.value.to && period.value.from <= period.value.to ? api<PackingData>(`/roastery/packing?from=${period.value.from}&to=${period.value.to}`) : Promise.resolve(null)),
  [() => period.value.from, () => period.value.to],
);
const byId = computed(() => new Map((products.data.value?.products ?? []).map((p) => [p.id, p])));
const kg = (productId: number, q: number) => (byId.value.get(productId)?.kg_per_unit ?? 0) * q;

const byProduct = computed(() => {
  const m = new Map<number, { product_id: number; quantity: number; kg: number; days: Set<string> }>();
  for (const l of data.value?.lines ?? []) {
    const r = m.get(l.product_id) ?? { product_id: l.product_id, quantity: 0, kg: 0, days: new Set<string>() };
    r.quantity += l.quantity;
    r.kg += kg(l.product_id, l.quantity);
    r.days.add(l.date);
    m.set(l.product_id, r);
  }
  return [...m.values()].sort((a, b) => b.kg - a.kg || b.quantity - a.quantity);
});
const byDay = computed(() => {
  const m = new Map<string, { date: string; lines: number; kg: number; pieces: number }>();
  for (const l of data.value?.lines ?? []) {
    const r = m.get(l.date) ?? { date: l.date, lines: 0, kg: 0, pieces: 0 };
    r.lines += 1;
    r.kg += kg(l.product_id, l.quantity);
    if (byId.value.get(l.product_id)?.unit === 'pcs') r.pieces += l.quantity;
    m.set(l.date, r);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
});
const totalKg = computed(() => byProduct.value.reduce((s, r) => s + r.kg, 0));
const totalPieces = computed(() => byProduct.value.filter((r) => byId.value.get(r.product_id)?.unit === 'pcs').reduce((s, r) => s + r.quantity, 0));
</script>

<template>
  <ErrorBox :error="error ?? products.error.value" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <div class="flex rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="Period">
      <button v-for="m in (['week', 'month', 'range'] as Mode[])" :key="m" class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="mode === m ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="mode = m">
        {{ m === 'range' ? 'Dates' : m === 'week' ? 'Week' : 'Month' }}
      </button>
    </div>
    <template v-if="mode !== 'range'">
      <button class="btn btn-quiet btn-icon" :aria-label="`Previous ${mode}`" @click="shift(-1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="min-w-40 text-center text-[17px] font-semibold">{{ period.label }}</h2>
      <button class="btn btn-quiet btn-icon" :aria-label="`Next ${mode}`" @click="shift(1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </template>
    <template v-else>
      <input v-model="range.from" class="input h-9 w-40" type="date" aria-label="From" />
      <span class="text-ink-3">to</span>
      <input v-model="range.to" class="input h-9 w-40" type="date" aria-label="To" />
    </template>
  </div>

  <template v-if="data && products.data.value">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
      <StatCard label="Coffee packed" :value="totalKg" :decimals="0" unit="kg" :detail="`${byProduct.length} ${byProduct.length === 1 ? 'product' : 'products'}`" />
      <StatCard label="Bags and packs" :value="totalPieces" unit="pcs" detail="Products counted in pieces" />
      <StatCard label="Packing days" :value="byDay.length" :detail="`${data.lines.length} lines`" />
    </div>

    <div class="grid gap-6 xl:grid-cols-[3fr_2fr]">
      <section class="card overflow-x-auto">
        <h3 class="px-5 pt-4 pb-2 text-[15px] font-semibold">By product</h3>
        <table class="table text-[13px]">
          <thead><tr><th>Product</th><th class="num">Packed</th><th class="num">Kg</th><th class="num">Days</th></tr></thead>
          <tbody>
            <tr v-for="r in byProduct" :key="r.product_id">
              <td>{{ shortName(byId.get(r.product_id)?.name ?? '') }}<p class="code">{{ byId.get(r.product_id)?.code }}</p></td>
              <td class="num whitespace-nowrap font-medium">{{ fmt(r.quantity) }} <span class="font-normal text-ink-3">{{ byId.get(r.product_id)?.unit }}</span></td>
              <td class="num">{{ r.kg ? fmt(r.kg, 1) : '—' }}</td>
              <td class="num">{{ r.days.size }}</td>
            </tr>
            <tr v-if="!byProduct.length"><td colspan="4" class="text-ink-3">Nothing packed in this period</td></tr>
          </tbody>
        </table>
      </section>
      <section class="card overflow-x-auto">
        <h3 class="px-5 pt-4 pb-2 text-[15px] font-semibold">By day</h3>
        <table class="table text-[13px]">
          <thead><tr><th>Day</th><th class="num">Kg</th><th class="num">Pieces</th></tr></thead>
          <tbody>
            <tr v-for="d in byDay" :key="d.date" class="cursor-pointer hover:bg-raised" :title="`Open ${fmtDay(d.date)}`" @click="emit('open-day', d.date)">
              <td class="whitespace-nowrap">{{ weekday(d.date) }} {{ fmtDay(d.date) }}</td>
              <td class="num font-medium">{{ fmt(d.kg, 1) }}</td>
              <td class="num">{{ d.pieces ? fmt(d.pieces) : '' }}</td>
            </tr>
            <tr v-if="!byDay.length"><td colspan="3" class="text-ink-3">Nothing packed in this period</td></tr>
          </tbody>
        </table>
        <p class="px-5 pb-4 text-[13px] text-ink-3">Click a day to open it. Kg only counts products with a weight.</p>
      </section>
    </div>
  </template>
</template>
