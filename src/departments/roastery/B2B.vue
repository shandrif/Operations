<script setup lang="ts">
// B2B: each B2B item's forecast for the month (saved as required) against what was produced (saved as completed), both typed in, as in the
// roastery's B2B target sheet. The app works out what is left and % done.
// Sold and stock on hand (SOH) come from the Warehouse's uploads (worker/b2b-warehouse.ts) and are read only.
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, fmtMonth, shiftMonth, todayLocal } from '@/format';
import { b2bRows, b2bTotals, type B2BLine } from '../../../worker/b2b';
import ErrorBox from '@/components/ErrorBox.vue';
import type { B2BData } from './types';

const thisMonth = todayLocal().slice(0, 7);
const month = ref(thisMonth);
const load = useLoad(() => api<B2BData>(`/roastery/b2b?month=${month.value}`), [month]);
const { error, reload } = load;
// Only the month on screen: while another month loads (or fails to), nothing of the last month shows or can be saved.
const data = computed(() => (load.data.value?.month === month.value ? load.data.value : null));

type Field = 'required' | 'completed';
// What is typed in each box, by product id ('' = empty). Reset whenever the month's data arrives.
const typed = ref<Record<number, Record<Field, string | number>>>({});
const saved = computed(() => Object.fromEntries((data.value?.lines ?? []).map((l) => [l.product_id, { required: l.required, completed: l.completed }])) as Record<number, B2BLine>);
const box = (v: number | null) => (v == null ? '' : String(v));
watch(data, () => {
  typed.value = Object.fromEntries((data.value?.products ?? []).map((p) => [p.id, { required: box(saved.value[p.id]?.required ?? null), completed: box(saved.value[p.id]?.completed ?? null) }]));
});
/** A typed box as a number, null when empty; NaN when it is not a number. */
const value = (id: number, f: Field) => {
  const v = typed.value[id]?.[f];
  return v === undefined || String(v).trim() === '' ? null : Number(v);
};
const lineNow = (id: number): B2BLine => ({ required: value(id, 'required'), completed: value(id, 'completed') });

const products = computed(() => data.value?.products ?? []);
// Rows use what is typed, so what is left and % done update as you type; items with saved figures stay even if no longer B2B.
const rows = computed(() => b2bRows(products.value, Object.fromEntries(products.value.map((p) => [p.id, lineNow(p.id)])), saved.value));
const totals = computed(() => b2bTotals(rows.value));
const wh = computed(() => data.value?.warehouse);
/** A Warehouse figure for one product, or null when there is none. */
const whOf = (f: 'sold' | 'soh', id: number) => wh.value?.[f]?.[id] ?? null;
const whTotal = (f: 'sold' | 'soh', unit: string) => (wh.value?.[f] ? rows.value.filter((r) => r.product.unit === unit).reduce((t, r) => t + (whOf(f, r.product.id) ?? 0), 0) : null);
const hasB2B = computed(() => products.value.some((p) => p.b2b));

const same = (a: number | null, b: number | null | undefined) => a === (b ?? null);
const changed = computed(() => rows.value.map((r) => r.product.id).filter((id) => !same(value(id, 'required'), saved.value[id]?.required) || !same(value(id, 'completed'), saved.value[id]?.completed)));
const invalid = computed(() => rows.value.some((r) => (['required', 'completed'] as Field[]).some((f) => {
  const v = value(r.product.id, f);
  return v != null && !(v >= 0);
})));

const busy = ref(false);
const saveError = ref<string | null>(null);
const note = ref<string | null>(null);
async function save() {
  busy.value = true;
  saveError.value = null;
  try {
    const lines = changed.value.map((id) => ({ product_id: id, ...lineNow(id) }));
    await api(`/roastery/b2b/${month.value}`, { method: 'PUT', body: { lines } });
    note.value = `Saved ${fmtMonth(month.value)}`;
    await reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function go(n: number) {
  if (changed.value.length && !confirm('Leave this month without saving what you typed?')) return;
  note.value = null;
  saveError.value = null;
  typed.value = {};
  month.value = shiftMonth(month.value, n);
}
const num = (n: number | null) => fmt(n, n && n % 1 ? 1 : 0);
const unitLabel = (u: string) => (u === 'pcs' ? 'pieces' : u === 'L' ? 'litres' : u);
const left = (n: number) => (n > 0 ? `${num(n)} left` : n < 0 ? `${num(-n)} over` : 'Done');
</script>

<template>
  <ErrorBox :error="error" />

  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-icon" aria-label="Previous month" @click="go(-1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="w-40 text-center text-[17px] font-semibold">{{ fmtMonth(month) }}</h2>
      <button class="btn btn-quiet btn-icon" aria-label="Next month" :disabled="month >= thisMonth" @click="go(1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <button v-if="data && rows.length" class="btn" :disabled="busy || !changed.length || invalid" @click="save">{{ busy ? 'Saving…' : changed.length ? `Save (${changed.length})` : 'Saved' }}</button>
  </div>
  <p v-if="note && !changed.length" class="notice">{{ note }}</p>
  <ErrorBox :error="saveError" />

  <template v-if="data">
    <div v-if="!hasB2B && !rows.length" class="card px-6 py-12 text-center">
      <h2 class="text-[17px] font-medium">No B2B items yet</h2>
      <p class="mx-auto mt-2 max-w-md text-ink-2">
        Mark the B2B items in <RouterLink to="/d/roastery/products" class="underline underline-offset-2">Products</RouterLink>. Each one then shows here with the forecast for the month and how many are produced.
      </p>
    </div>

    <template v-else>
      <div v-if="totals.length" class="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="t in totals" :key="t.unit" class="card card-pad">
          <p class="text-[13px] text-ink-2">B2B target in {{ unitLabel(t.unit) }}</p>
          <p class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ t.pct == null ? '—' : `${fmt(t.pct, 0)}%` }}</p>
          <div class="mt-3 h-2 rounded-full bg-raised"><div class="h-2 rounded-full bg-good" :style="{ width: `${Math.min(t.pct ?? 0, 100)}%` }" /></div>
          <p class="mt-2 text-[13px] text-ink-3 tabular-nums">{{ num(t.completed) }} of {{ num(t.required) }} produced · {{ left(t.remaining) }}</p>
        </div>
      </div>

      <section class="card relative overflow-x-auto">
        <table class="table min-w-[960px] text-[13px]">
          <thead>
            <tr><th>SKU</th><th>Item</th><th class="num w-36">Forecast</th><th class="num w-36">Produced</th><th class="num">Sold</th><th class="num" title="Stock on hand">SOH</th><th class="num">Left</th><th class="w-36">Done</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.product.id">
              <td class="code whitespace-nowrap">{{ r.product.code }}</td>
              <td class="whitespace-normal">
                {{ r.product.name }}
                <p v-if="!r.product.b2b" class="text-ink-3">No longer marked B2B</p>
              </td>
              <td class="num">
                <label class="sr-only" :for="`req-${r.product.id}`">Forecast of {{ r.product.name }}</label>
                <input :id="`req-${r.product.id}`" v-model="typed[r.product.id].required" class="input h-8 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" placeholder="—" />
              </td>
              <td class="num">
                <label class="sr-only" :for="`done-${r.product.id}`">Produced of {{ r.product.name }}</label>
                <input :id="`done-${r.product.id}`" v-model="typed[r.product.id].completed" class="input h-8 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" placeholder="—" />
              </td>
              <td v-for="f in (['sold', 'soh'] as const)" :key="f" class="num" :class="whOf(f, r.product.id) == null ? 'text-ink-3' : ''">{{ num(whOf(f, r.product.id)) }}</td>
              <td class="num whitespace-nowrap">
                <span v-if="r.remaining != null" :class="r.remaining < 0 ? 'text-good' : r.remaining > 0 ? '' : 'text-ink-3'">{{ left(r.remaining) }}</span>
                <span v-else class="text-ink-3">—</span>
              </td>
              <td>
                <div v-if="r.pct != null" class="flex items-center gap-2">
                  <div class="h-1.5 flex-1 rounded-full bg-raised"><div class="h-1.5 rounded-full" :class="r.pct >= 100 ? 'bg-good' : 'bg-ink-2'" :style="{ width: `${Math.min(r.pct, 100)}%` }" /></div>
                  <span class="w-11 text-right tabular-nums">{{ fmt(r.pct, 0) }}%</span>
                </div>
                <span v-else class="text-ink-3">—</span>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr v-for="t in totals" :key="t.unit" class="font-medium">
              <td class="border-t border-line-strong" />
              <td class="border-t border-line-strong">Total in {{ unitLabel(t.unit) }}</td>
              <td class="num border-t border-line-strong">{{ num(t.required) }}</td>
              <td class="num border-t border-line-strong">{{ num(t.completed) }}</td>
              <td class="num border-t border-line-strong">{{ num(whTotal('sold', t.unit)) }}</td>
              <td class="num border-t border-line-strong">{{ num(whTotal('soh', t.unit)) }}</td>
              <td class="num border-t border-line-strong whitespace-nowrap">{{ left(t.remaining) }}</td>
              <td class="border-t border-line-strong tabular-nums">{{ t.pct == null ? '' : `${fmt(t.pct, 0)}%` }}</td>
            </tr>
          </tfoot>
        </table>
        <p class="border-t border-line px-4 py-3 text-[13px] text-ink-3">Forecast is the month's B2B target; produced is how many are done. Left is forecast minus produced. In the totals, extra pieces on one item do not count towards another item's target.</p>
        <p class="px-4 pb-3 text-[13px] text-ink-3">
          Sold and SOH come from the Warehouse.
          {{ wh?.sold_to ? `Sold is B2B sales up to ${fmtDate(wh.sold_to)}, after returns.` : 'The Warehouse has not uploaded B2B sales for this month.' }}
          {{ wh?.soh_date ? `SOH is usable stock in all warehouses, report of ${fmtDate(wh.soh_date)}.` : month === thisMonth ? 'There is no On Hand report yet.' : 'SOH shows for the current month only.' }}
        </p>
        <p v-if="wh?.unmatched.length" class="px-4 pb-3 text-[13px] text-bad">Sold but not matched to any item, so not counted above: {{ wh.unmatched.map((u) => `${u.name} (${num(u.quantity)})`).join(', ') }}</p>
      </section>
    </template>
  </template>
</template>
