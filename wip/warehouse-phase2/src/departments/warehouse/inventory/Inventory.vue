<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, Pencil, Search, Upload } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import MonthNav from './MonthNav.vue';
import UploadCount from './UploadCount.vue';
import EditItem from './EditItem.vue';
import { downloadTemplate } from './sheet';
import { countTotals, fmtCost, fmtQty, lines, pct, type CountData, type Item } from './types';

// 'Inventory Count ': the month-end physical count of every item in each count location, valued at average cost.
const month = ref(''); // blank: the API picks the latest month with a count
const { data, error, reload } = useLoad(() => api<CountData>(`/warehouse/inventory/count${month.value ? `?month=${month.value}` : ''}`), [month]);
const shown = computed(() => data.value?.month ?? '');

const all = computed(() => (data.value ? lines(data.value.items) : []));
const totals = computed(() => (data.value ? countTotals(data.value.items, data.value.locations.length) : null));
const categories = computed(() => [...new Set(all.value.map((l) => l.category))].sort());
// Bars are scaled to the largest location so small ones stay readable; the share is printed beside each.
const maxValue = computed(() => Math.max(...(totals.value?.location_values ?? [0]), 0));

const query = ref('');
const cat = ref('');
const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return all.value.filter((l) => (!cat.value || l.category === cat.value) && (!q || l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q)));
});
const shownValue = computed(() => rows.value.reduce((t, l) => t + l.value, 0));

const uploading = ref(false);
function uploaded(m: string) {
  uploading.value = false;
  if (m === month.value) reload();
  else month.value = m;
}
const editing = ref<Item | null>(null);
function edited(it: Item) {
  editing.value = null;
  const i = data.value!.items.findIndex((x) => x.id === it.id);
  if (i >= 0) data.value!.items.splice(i, 1, it);
  else reload();
}

const actionError = ref<string | null>(null);
async function template() {
  if (data.value) await downloadTemplate(shown.value, data.value);
}
async function remove() {
  if (!confirm(`Delete the whole ${fmtMonth(shown.value)} count? This cannot be undone here; upload the file again to bring it back.`)) return;
  actionError.value = null;
  try {
    await api(`/warehouse/inventory/count/${shown.value}`, { method: 'DELETE' });
    month.value = '';
    reload();
  } catch (e) {
    actionError.value = (e as Error).message;
  }
}
</script>

<template>
  <ErrorBox :error="error ?? actionError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <MonthNav :month="shown" :months="data?.months ?? []" @go="month = $event" />
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" :disabled="!data" @click="template"><Download :size="16" :stroke-width="1.5" />Download template</button>
      <button class="btn btn-sm" :disabled="!data" @click="uploading = true"><Upload :size="16" :stroke-width="1.5" />Upload count</button>
    </div>
  </div>

  <div v-if="data && !data.items.length" class="card card-pad text-ink-2">
    No count is saved for {{ fmtMonth(shown) }}. Download the template, fill in each location's quantities and upload it.
  </div>

  <template v-if="data && totals && data.items.length">
    <div class="card card-pad mb-4">
      <div class="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p class="text-[13px] text-ink-2">Total stock value</p>
          <p class="mt-2 text-[44px] leading-none font-medium tabular-nums">
            <NumberTicker :value="totals.total" :decimal-places="0" :duration="700" /><span class="ml-2 text-xl text-ink-2">SAR</span>
          </p>
          <p class="mt-2 text-[13px] text-ink-3">{{ fmt(data.items.length) }} items counted at month end, valued at average cost</p>
        </div>
      </div>
      <div class="mt-6 grid gap-2.5">
        <div v-for="(l, k) in data.locations" :key="l.id" class="grid grid-cols-[minmax(130px,180px)_1fr_120px_56px] items-center gap-3 text-sm">
          <span class="truncate text-ink-2">{{ l.name }}</span>
          <div class="h-2.5 rounded-full bg-raised" :aria-label="`${l.name} ${pct(totals.shares[k])}`">
            <div class="h-full rounded-full bg-teal" :style="{ width: maxValue ? `${(totals.location_values[k] / maxValue) * 100}%` : '0%' }" />
          </div>
          <span class="text-right tabular-nums">{{ fmt(totals.location_values[k]) }}</span>
          <span class="text-right tabular-nums text-ink-2">{{ pct(totals.shares[k]) }}</span>
        </div>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-3">
      <div class="relative">
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="query" class="input h-9 w-72 pl-9 text-sm" placeholder="Search code or item" aria-label="Search code or item" />
      </div>
      <select v-model="cat" class="input h-9 w-48 text-sm" aria-label="Category">
        <option value="">All categories</option>
        <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
      </select>
      <p class="ml-auto text-[13px] text-ink-2 tabular-nums">{{ fmt(rows.length) }} items · {{ fmt(shownValue) }} SAR</p>
    </div>

    <div class="card overflow-x-auto">
      <table class="table min-w-[1180px]">
        <thead>
          <tr>
            <th>Code</th><th>Item</th><th>Unit</th><th class="text-right">Average cost</th>
            <th v-for="l in data.locations" :key="l.id" class="text-right">{{ l.name }}</th>
            <th class="text-right">Total qty</th><th class="text-right">Value (SAR)</th><th class="w-10"><span class="sr-only">Edit</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in rows" :key="l.id">
            <td class="code">{{ l.code }}</td>
            <td class="max-w-[280px] truncate" :title="l.name">{{ l.name }}</td>
            <td class="text-ink-2">{{ l.unit }}</td>
            <td class="num" :class="l.avg_cost === 0 ? 'text-bad' : ''" :title="l.avg_cost === 0 ? 'No average cost: this item is valued at 0' : undefined">{{ fmtCost(l.avg_cost) }}</td>
            <td v-for="(q, k) in l.qty" :key="k" class="num" :class="q ? '' : 'text-ink-3'">{{ fmtQty(q) }}</td>
            <td class="num font-medium">{{ fmtQty(l.total_qty) }}</td>
            <td class="num">{{ fmt(l.value, 2) }}</td>
            <td class="px-1">
              <button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit ${l.code}`" @click="editing = l"><Pencil :size="16" :stroke-width="1.5" /></button>
            </td>
          </tr>
          <tr v-if="!rows.length"><td :colspan="data.locations.length + 7" class="text-center text-ink-2">No items match.</td></tr>
        </tbody>
        <tbody>
          <tr class="border-t-2 border-ink font-semibold">
            <td colspan="4">Stock value (SAR)</td>
            <td v-for="(v, k) in totals.location_values" :key="k" class="num">{{ fmt(v) }}</td>
            <td />
            <td class="num">{{ fmt(totals.total, 2) }}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
    <div class="mt-3 flex flex-wrap items-start justify-between gap-3">
      <p class="text-[13px] text-ink-3">
        Value = quantity × average cost. Totals are for all items of the month, whatever the search. Costs in red are 0, so
        that stock is valued at 0.
      </p>
      <button class="btn btn-danger btn-sm" @click="remove">Delete this month's count</button>
    </div>
  </template>

  <UploadCount v-if="uploading && data" :data="data" @close="uploading = false" @saved="uploaded" />
  <EditItem v-if="editing && data" :item="editing" :month="shown" :locations="data.locations" @close="editing = null" @saved="edited" />
</template>
