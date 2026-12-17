<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Plus, Trash2, X } from 'lucide-vue-next';
import { api } from '@/api';
import { fmtDate } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { MONTHS, cell, fromInput, lineTable, monthKey, pct, toInput, type B2BData, type Line } from './types';

// One customer's product lines ('B2B Sales' sheet): qty by month, Total QTY, % of customer, % of all lines and the
// line's total net sales. Quantities and totals save when you leave a box.
const props = defineProps<{ data: B2BData; customerId: number; editableTo: string }>();
const emit = defineEmits<{ close: []; reload: []; qty: [lineId: number, month: string, qty: number | null]; line: [lineId: number, fields: Partial<Line>] }>();

const customer = computed(() => props.data.customers.find((c) => c.id === props.customerId));
const products = computed(() => new Map(props.data.products.map((p) => [p.id, p])));
const table = computed(() => lineTable(props.data.lines, props.data.line_months, props.data.year));
const rows = computed(() => table.value.rows.filter((r) => r.line.customer_id === props.customerId));
const sub = computed(() => table.value.customers.get(props.customerId) ?? { qty_total: 0, total_sales: 0 });
const monthTotals = computed(() => MONTHS.map((_, i) => rows.value.reduce<number | null>((s, r) => (r.qty[i] == null ? s : (s ?? 0) + r.qty[i]!), null)));
const through = computed(() => [...new Set(rows.value.map((r) => r.line.sales_through).filter(Boolean))] as string[]);
const unused = computed(() => props.data.products.filter((p) => p.active && !rows.value.some((r) => r.line.product_id === p.id)));

// Typed values: "lineId:i" for months, "lineId:sales" for the total.
const cells = ref<Record<string, string>>({});
function fill() {
  const next: Record<string, string> = {};
  for (const r of rows.value) {
    r.qty.forEach((v, i) => (next[`${r.line.id}:${i}`] = toInput(v)));
    next[`${r.line.id}:sales`] = toInput(r.line.total_sales);
  }
  cells.value = next;
}
watch(() => [props.customerId, props.data], fill, { immediate: true });

const error = ref<string | null>(null);
const saved = ref<string | null>(null);
async function saveQty(line: Line, i: number) {
  const key = `${line.id}:${i}`;
  const v = fromInput(cells.value[key]);
  error.value = null;
  if (v === 'bad' || (typeof v === 'number' && !Number.isInteger(v))) return (error.value = `${MONTHS[i]}: enter a whole number, or leave it blank.`);
  try {
    await api(`/warehouse/b2b/lines/${line.id}/months/${monthKey(props.data.year, i)}`, { method: 'PUT', body: { qty: v } });
    emit('qty', line.id, monthKey(props.data.year, i), v);
    saved.value = key;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function saveSales(line: Line) {
  const key = `${line.id}:sales`;
  const v = fromInput(cells.value[key]);
  error.value = null;
  if (v === 'bad') return (error.value = 'Total net sales must be a number, or blank.');
  try {
    await api(`/warehouse/b2b/lines/${line.id}`, { method: 'PATCH', body: { total_sales: v } });
    emit('line', line.id, { total_sales: v });
    saved.value = key;
  } catch (e) {
    error.value = (e as Error).message;
  }
}

const adding = ref<number | ''>('');
async function addLine() {
  if (!adding.value) return;
  error.value = null;
  try {
    await api('/warehouse/b2b/lines', { body: { year: props.data.year, customer_id: props.customerId, product_id: adding.value } });
    adding.value = '';
    emit('reload');
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function removeLine(line: Line) {
  const name = products.value.get(line.product_id)?.name ?? 'this product';
  if (!confirm(`Remove the ${name} line and its quantities for ${props.data.year}?`)) return;
  error.value = null;
  try {
    await api(`/warehouse/b2b/lines/${line.id}`, { method: 'DELETE' });
    emit('reload');
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>

<template>
  <section class="card mt-4">
    <div class="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
      <div>
        <h2 class="text-[17px] font-semibold">{{ customer?.name }}</h2>
        <p class="mt-0.5 text-[13px] text-ink-2">
          Products bought in {{ data.year }}, quantity by month.
          <template v-if="through.length">Total net sales covers 1 Jan to {{ through.map((d) => fmtDate(d)).join(', ') }}.</template>
        </p>
      </div>
      <button class="btn btn-quiet btn-icon btn-sm" aria-label="Close" @click="emit('close')"><X :size="16" :stroke-width="1.5" /></button>
    </div>
    <div class="px-5 pt-4"><ErrorBox :error="error" /></div>
    <div class="overflow-x-auto">
      <table class="table min-w-[1500px]">
        <thead>
          <tr>
            <th>Category</th>
            <th class="sticky left-0 z-10 bg-card">Product</th>
            <th v-for="m in MONTHS" :key="m" class="text-right">{{ m }}</th>
            <th class="text-right">Total qty</th>
            <th class="text-right">% of customer</th>
            <th class="text-right">% of all lines</th>
            <th class="text-right">Total net sales</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-if="!rows.length"><td :colspan="MONTHS.length + 7" class="text-ink-3">No product lines for this customer in {{ data.year }} yet.</td></tr>
          <tr v-for="r in rows" :key="r.line.id">
            <td class="text-[13px] whitespace-nowrap text-ink-2">{{ products.get(r.line.product_id)?.category || '—' }}</td>
            <td class="sticky left-0 z-10 min-w-[240px] bg-card">{{ products.get(r.line.product_id)?.name }}</td>
            <td v-for="(m, i) in MONTHS" :key="m" class="px-1">
              <input
                v-model="cells[`${r.line.id}:${i}`]"
                class="input h-9 w-[68px] px-2 text-right tabular-nums"
                :class="saved === `${r.line.id}:${i}` ? 'border-good' : ''"
                inputmode="numeric"
                :disabled="monthKey(data.year, i) > editableTo"
                :aria-label="`${products.get(r.line.product_id)?.name} ${m} ${data.year} quantity`"
                @change="saveQty(r.line, i)"
              />
            </td>
            <td class="num font-medium">{{ cell(r.qty_total) }}</td>
            <td class="num">{{ pct(r.pct_customer) }}</td>
            <td class="num text-ink-2">{{ pct(r.pct_grand) }}</td>
            <td class="px-1">
              <input
                v-model="cells[`${r.line.id}:sales`]"
                class="input h-9 w-[120px] px-2 text-right tabular-nums"
                :class="saved === `${r.line.id}:sales` ? 'border-good' : ''"
                inputmode="decimal"
                :aria-label="`${products.get(r.line.product_id)?.name} total net sales`"
                @change="saveSales(r.line)"
              />
            </td>
            <td class="px-1">
              <button class="btn btn-quiet btn-icon btn-sm border-0 text-ink-3 hover:text-bad" :aria-label="`Remove ${products.get(r.line.product_id)?.name}`" @click="removeLine(r.line)">
                <Trash2 :size="16" :stroke-width="1.5" />
              </button>
            </td>
          </tr>
        </tbody>
        <tbody>
          <tr class="border-t-2 border-ink font-semibold">
            <td />
            <td class="sticky left-0 z-10 bg-card">Customer total</td>
            <td v-for="(v, i) in monthTotals" :key="i" class="num">{{ cell(v) }}</td>
            <td class="num">{{ cell(sub.qty_total) }}</td>
            <td class="num">{{ rows.length ? pct(sub.qty_total === 0 ? null : 1) : '—' }}</td>
            <td class="num">{{ pct(table.totals.qty_total === 0 ? null : sub.qty_total / table.totals.qty_total) }}</td>
            <td class="num">{{ cell(sub.total_sales, 2) }}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
    <form class="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4" @submit.prevent="addLine">
      <label class="sr-only" for="b2b-add-line">Product</label>
      <select id="b2b-add-line" v-model="adding" class="input h-9 w-auto max-w-[360px] text-sm">
        <option value="">Choose a product…</option>
        <option v-for="p in unused" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
      <button class="btn btn-quiet btn-sm" :disabled="!adding"><Plus :size="16" :stroke-width="1.5" />Add product line</button>
    </form>
  </section>
</template>
