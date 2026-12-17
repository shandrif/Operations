<script setup lang="ts">
// B2B: for each B2B item, how much was produced in the month (from Production) against how much was sold (typed in).
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth, shiftMonth, todayLocal } from '@/format';
import { b2bRows, b2bTotals } from '../../../worker/b2b';
import ErrorBox from '@/components/ErrorBox.vue';
import type { B2BData } from './types';

const thisMonth = todayLocal().slice(0, 7);
const month = ref(thisMonth);
const load = useLoad(() => api<B2BData>(`/roastery/b2b?month=${month.value}`), [month]);
const { error, reload } = load;
// Only the month on screen: while another month loads (or fails to), nothing of the last month shows or can be saved.
const data = computed(() => (load.data.value?.month === month.value ? load.data.value : null));

// What is typed in each Sold box, by product id ('' = not entered). Reset whenever the month's data arrives.
const typed = ref<Record<number, string | number>>({});
const saved = computed(() => Object.fromEntries((data.value?.sold ?? []).map((s) => [s.product_id, s.quantity])) as Record<number, number>);
watch(data, () => {
  typed.value = { ...saved.value };
});
/** The typed value as a number, null when empty; NaN when it is not a number. */
const value = (id: number) => {
  const v = typed.value[id];
  return v === undefined || String(v).trim() === '' ? null : Number(v);
};
// Sold as on screen: what is typed where something was typed (an emptied box counts as no sales), else what is saved.
const soldNow = computed(() => {
  const out: Record<number, number> = {};
  for (const id of new Set([...Object.keys(saved.value), ...Object.keys(typed.value)].map(Number))) {
    const v = id in typed.value ? value(id) : saved.value[id];
    if (v != null && Number.isFinite(v)) out[id] = v;
  }
  return out;
});

const produced = computed(() => Object.fromEntries((data.value?.produced ?? []).map((p) => [p.product_id, p.quantity])) as Record<number, number>);
// Rows use what is typed, so the difference updates as you type; items with saved sales stay even if no longer B2B.
const rows = computed(() => b2bRows(data.value?.products ?? [], produced.value, soldNow.value).filter((r) => r.product.b2b || saved.value[r.product.id] != null));
const totals = computed(() => b2bTotals(rows.value));
const hasB2B = computed(() => (data.value?.products ?? []).some((p) => p.b2b));

const changed = computed(() => rows.value.map((r) => r.product.id).filter((id) => value(id) !== (saved.value[id] ?? null)));
const invalid = computed(() => rows.value.some((r) => {
  const v = value(r.product.id);
  return v != null && !(v >= 0);
}));
const future = computed(() => month.value > thisMonth);

const busy = ref(false);
const saveError = ref<string | null>(null);
const note = ref<string | null>(null);
async function save() {
  busy.value = true;
  saveError.value = null;
  try {
    const sold = changed.value.map((id) => ({ product_id: id, quantity: value(id) }));
    await api(`/roastery/b2b/${month.value}`, { method: 'PUT', body: { sold } });
    note.value = `Saved sales for ${fmtMonth(month.value)}`;
    await reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function go(n: number) {
  if (changed.value.length && !confirm('Leave this month without saving the sales you typed?')) return;
  note.value = null;
  saveError.value = null;
  typed.value = {};
  month.value = shiftMonth(month.value, n);
}
const unit = (u: string) => (u === 'pcs' ? 'pcs' : u);
const signed = (n: number) => (n > 0 ? `+${fmt(n, n % 1 ? 1 : 0)}` : fmt(n, n % 1 ? 1 : 0));
</script>

<template>
  <ErrorBox :error="error" />

  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-icon" aria-label="Previous month" @click="go(-1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="w-40 text-center text-[17px] font-semibold">{{ fmtMonth(month) }}</h2>
      <button class="btn btn-quiet btn-icon" aria-label="Next month" :disabled="future || month === thisMonth" @click="go(1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <button v-if="data && rows.length" class="btn" :disabled="busy || !changed.length || invalid" @click="save">{{ busy ? 'Saving…' : changed.length ? `Save sales (${changed.length})` : 'Saved' }}</button>
  </div>
  <p v-if="note && !changed.length" class="notice">{{ note }}</p>
  <ErrorBox :error="saveError" />

  <template v-if="data">
    <div v-if="!hasB2B && !rows.length" class="card px-6 py-12 text-center">
      <h2 class="text-[17px] font-medium">No B2B items yet</h2>
      <p class="mx-auto mt-2 max-w-md text-ink-2">
        Mark the B2B items in <RouterLink to="/d/roastery/products" class="underline underline-offset-2">Products</RouterLink>. Each one then shows here with how much was produced in the month, how much was sold, and the difference.
      </p>
    </div>

    <section v-else class="card relative overflow-x-auto">
      <table class="table min-w-[760px] text-[13px]">
        <thead>
          <tr><th>SKU</th><th>Item</th><th class="num">Produced</th><th class="num w-40">Sold</th><th class="num">Difference</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.product.id">
            <td class="code whitespace-nowrap">{{ r.product.code }}</td>
            <td class="whitespace-normal">
              {{ r.product.name }}
              <p v-if="!r.product.b2b" class="text-ink-3">No longer marked B2B</p>
            </td>
            <td class="num whitespace-nowrap">{{ fmt(r.produced, r.produced % 1 ? 1 : 0) }}<span class="ml-1 text-ink-3">{{ unit(r.product.unit) }}</span></td>
            <td class="num">
              <label class="sr-only" :for="`sold-${r.product.id}`">Sold of {{ r.product.name }}</label>
              <input :id="`sold-${r.product.id}`" v-model="typed[r.product.id]" class="input h-8 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" placeholder="—" />
            </td>
            <td class="num whitespace-nowrap">
              <template v-if="r.difference != null">
                <span class="text-sm font-medium" :class="r.difference < 0 && 'text-bad'">{{ signed(r.difference) }}</span>
                <span class="ml-1 text-ink-3">{{ unit(r.product.unit) }}</span>
              </template>
              <span v-else class="text-ink-3">—</span>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr v-for="t in totals" :key="t.unit" class="font-medium">
            <td class="border-t border-line-strong" />
            <td class="border-t border-line-strong">Total in {{ t.unit === 'pcs' ? 'pieces' : t.unit === 'L' ? 'litres' : t.unit }}</td>
            <td class="num border-t border-line-strong whitespace-nowrap">{{ fmt(t.produced, t.produced % 1 ? 1 : 0) }} {{ unit(t.unit) }}</td>
            <td class="num border-t border-line-strong whitespace-nowrap">{{ fmt(t.sold, t.sold % 1 ? 1 : 0) }} {{ unit(t.unit) }}</td>
            <td class="num border-t border-line-strong whitespace-nowrap" :class="t.difference < 0 && 'text-bad'">{{ signed(t.difference) }} {{ unit(t.unit) }}</td>
          </tr>
        </tfoot>
      </table>
      <p class="border-t border-line px-4 py-3 text-[13px] text-ink-3">Produced comes from the Production tab. Difference is produced minus sold; below zero means more was sold than produced this month.</p>
    </section>
  </template>
</template>
