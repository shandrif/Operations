<script setup lang="ts">
import { computed, ref } from 'vue';
import { Search } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import MonthNav from './MonthNav.vue';
import { ABC_B, ABC_C, CLASSES, abcSummary, byValue, fmtCost, fmtQty, lines, pct, type AbcClass, type CountData } from './types';

// 'Items Classification': every item of a month's count ranked by stock value, with its share, cumulative share and
// ABC class (A up to 80% of value, B up to 95%, C the rest).
const month = ref('');
const { data, error } = useLoad(() => api<CountData>(`/warehouse/inventory/count${month.value ? `?month=${month.value}` : ''}`), [month]);
const shown = computed(() => data.value?.month ?? '');

const ranked = computed(() => (data.value ? lines(data.value.items).sort(byValue) : []));
const summary = computed(() => abcSummary(ranked.value));
const total = computed(() => ranked.value.reduce((t, l) => t + l.value, 0));

const cls = ref<AbcClass | ''>('');
const query = ref('');
const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return ranked.value
    .map((l, i) => ({ ...l, rank: i + 1 }))
    .filter((l) => (!cls.value || l.cls === cls.value) && (!q || l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q)));
});

const tone: Record<AbcClass, string> = { A: 'badge-good', B: 'badge-tan', C: '' };
const bar: Record<AbcClass, string> = { A: 'bg-good', B: 'bg-tan', C: 'bg-ink-3/30' };
const rule: Record<AbcClass, string> = {
  A: `Up to ${ABC_B * 100}% of value`,
  B: `${ABC_B * 100}% to ${ABC_C * 100}%`,
  C: `From ${ABC_C * 100}%`,
};
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <MonthNav :month="shown" :months="data?.months ?? []" @go="month = $event" />
    <p class="text-ink-2">Classes come from the month's count. Upload or edit it on the Inventory tab.</p>
  </div>

  <div v-if="data && !data.items.length" class="card card-pad text-ink-2">No count is saved for {{ fmtMonth(shown) }}.</div>

  <template v-if="data && ranked.length">
    <div class="card card-pad mb-4">
      <div class="flex flex-wrap items-baseline justify-between gap-3">
        <p class="text-[13px] text-ink-2">Stock value by class</p>
        <p class="text-[13px] text-ink-3 tabular-nums">{{ fmt(total) }} SAR · {{ fmt(ranked.length) }} items</p>
      </div>
      <div class="mt-3 flex h-3 overflow-hidden rounded-full bg-raised" role="img" :aria-label="CLASSES.map((k) => `${k} ${pct(summary[k].share)}`).join(', ')">
        <div v-for="k in CLASSES" :key="k" :class="bar[k]" :style="{ width: `${(summary[k].share ?? 0) * 100}%` }" />
      </div>
      <div class="mt-5 grid gap-4 sm:grid-cols-3">
        <button
          v-for="k in CLASSES"
          :key="k"
          class="rounded-xl border p-4 text-left transition-colors duration-150"
          :class="cls === k ? 'border-ink' : 'border-line hover:border-line-strong'"
          :aria-pressed="cls === k"
          @click="cls = cls === k ? '' : k"
        >
          <div class="flex items-center justify-between">
            <span class="badge" :class="tone[k]">Class {{ k }}</span>
            <span class="text-[13px] text-ink-3">{{ rule[k] }}</span>
          </div>
          <p class="mt-3 text-[26px] leading-none font-medium tabular-nums">{{ pct(summary[k].share) }}</p>
          <p class="mt-2 text-[13px] text-ink-2 tabular-nums">{{ fmt(summary[k].value) }} SAR · {{ fmt(summary[k].count) }} items</p>
        </button>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-3">
      <div class="relative">
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="query" class="input h-9 w-72 pl-9 text-sm" placeholder="Search code or item" aria-label="Search code or item" />
      </div>
      <div class="flex gap-1" role="group" aria-label="Class">
        <button v-for="k in ['', ...CLASSES] as const" :key="k" class="btn btn-sm" :class="cls === k ? '' : 'btn-quiet'" @click="cls = k">{{ k ? `Class ${k}` : 'All' }}</button>
      </div>
      <p class="ml-auto text-[13px] text-ink-2 tabular-nums">{{ fmt(rows.length) }} items</p>
    </div>

    <div class="card overflow-x-auto">
      <table class="table min-w-[1040px]">
        <thead>
          <tr>
            <th class="text-right">#</th><th>Code</th><th>Item</th><th>Unit</th><th class="text-right">Stock on hand</th><th class="text-right">Average cost</th>
            <th class="text-right">Value (SAR)</th><th class="text-right">Stock %</th><th class="text-right">Cumulative %</th><th>Class</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in rows" :key="l.id">
            <td class="num text-ink-3">{{ l.rank }}</td>
            <td class="code">{{ l.code }}</td>
            <td class="max-w-[300px] truncate" :title="l.name">{{ l.name }}</td>
            <td class="text-ink-2">{{ l.unit }}</td>
            <td class="num">{{ fmtQty(l.total_qty) }}</td>
            <td class="num">{{ fmtCost(l.avg_cost) }}</td>
            <td class="num">{{ fmt(l.value, 2) }}</td>
            <td class="num">{{ pct(l.share, 2) }}</td>
            <td class="num">{{ pct(l.cumulative_pct, 2) }}</td>
            <td>
              <span class="badge" :class="tone[l.cls]">{{ l.cls }}</span>
              <span v-if="l.avg_cost === 0 && l.total_qty > 0" class="ml-1.5 text-[12px] text-bad">not valued</span>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="10" class="text-center text-ink-2">No items match.</td></tr>
        </tbody>
      </table>
    </div>
    <p class="mt-3 text-[13px] text-ink-3">
      Value = stock on hand × average cost. Cumulative % is the value of this item and every item worth at least as much,
      over the total, as in the Excel; items with the same value share the same cumulative %. Items with no average cost
      are valued at 0 and fall in C.
    </p>
  </template>
</template>
