<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import SalesBars from './SalesBars.vue';
import CustomerLines from './CustomerLines.vue';
import EnterMonth from './EnterMonth.vue';
import { MONTHS, cell, monthKey, pct, reconcile, yearTable, type B2BData, type Customer, type Fig, type Line, type Product } from './types';

// B2B sales ('B2B' and 'B2B Sales' sheets): a year of monthly qty and net sales by customer and by product, with each
// one's share of the total, VAT, and a drill-down into a customer's product lines.
const thisMonth = todayLocal().slice(0, 7);
const year = ref(''); // blank: the API picks the latest year with figures
const { data, error, reload } = useLoad(() => api<B2BData>(`/warehouse/b2b${year.value ? `?year=${year.value}` : ''}`), [year]);
const shown = computed(() => data.value?.year ?? '');
const firstYear = computed(() => data.value?.years[0] ?? shown.value);

const view = ref<'customer' | 'product'>('customer');
const measure = ref<'sales' | 'qty'>('sales');
const customers = computed(() => (data.value ? yearTable(data.value.customers, data.value.customer_months, shown.value) : null));
const products = computed(() => (data.value ? yearTable(data.value.products, data.value.product_months, shown.value) : null));
const table = computed(() => (view.value === 'customer' ? customers.value : products.value));
const gaps = computed(() => (customers.value && products.value ? reconcile(products.value.totals, customers.value.totals) : []));
const buying = computed(() => customers.value?.rows.filter((r) => r.sales_total !== 0 || r.qty_total !== 0).length ?? 0);
const lastIndex = computed(() => {
  const m = data.value?.latest_in_year;
  return m ? Number(m.slice(5)) - 1 : null;
});
const gapText = (g: { month: number; qty: number; sales: number }) =>
  [MONTHS[g.month], g.qty ? `${g.qty > 0 ? '+' : ''}${cell(g.qty)} units` : '', g.sales ? `${g.sales > 0 ? '+' : ''}SAR ${cell(g.sales, 2)}` : ''].filter(Boolean).join(' ');

// ---------- local updates after a save, so what is typed elsewhere stays ----------
function applyFig(kind: 'customer' | 'product', id: number, month: string, fig: Fig | null) {
  const list = kind === 'customer' ? data.value!.customer_months : data.value!.product_months;
  const i = list.findIndex((f) => f.id === id && f.month === month);
  if (i >= 0) list.splice(i, 1);
  if (fig) list.push(fig);
}
function applyQty(lineId: number, month: string, qty: number | null) {
  const list = data.value!.line_months;
  const i = list.findIndex((m) => m.line_id === lineId && m.month === month);
  if (i >= 0) list.splice(i, 1);
  if (qty != null) list.push({ line_id: lineId, month, qty });
}
function applyLine(lineId: number, fields: Partial<Line>) {
  const l = data.value!.lines.find((x) => x.id === lineId);
  if (l) Object.assign(l, fields);
}

// ---------- drill-down ----------
const drill = ref<number | null>(null);
async function openCustomer(id: number) {
  drill.value = drill.value === id ? null : id;
  await nextTick();
  if (drill.value) document.getElementById('b2b-lines')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- enter a month ----------
const entering = ref(false);
const enterMonth = computed(() => {
  const m = data.value?.latest_in_year;
  if (m) return m;
  return shown.value === thisMonth.slice(0, 4) ? thisMonth : `${shown.value}-01`;
});
const editableTo = computed(() => thisMonth);

// ---------- add / edit a customer or product ----------
interface Form { kind: 'customer' | 'product'; id?: number; name: string; erp_name: string; category: string; active: number }
const editing = ref<Form | null>(null);
const busy = ref(false);
const formError = ref<string | null>(null);
const categories = computed(() => [...new Set((data.value?.products ?? []).map((p) => p.category).filter(Boolean))].sort());
function openForm(kind: 'customer' | 'product', x?: Customer | Product) {
  formError.value = null;
  editing.value = x
    ? { kind, id: x.id, name: x.name, erp_name: x.erp_name, category: (x as Product).category ?? '', active: x.active }
    : { kind, name: '', erp_name: '', category: '', active: 1 };
}
async function send(payload: Record<string, unknown>) {
  const f = editing.value!;
  busy.value = true;
  formError.value = null;
  try {
    if (f.id) await api(`/warehouse/b2b/${f.kind}s/${f.id}`, { method: 'PATCH', body: payload });
    else await api(`/warehouse/b2b/${f.kind}s`, { body: payload });
    editing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function saveForm() {
  const f = editing.value!;
  send({ name: f.name, erp_name: f.erp_name, ...(f.kind === 'product' ? { category: f.category } : {}) });
}
const series = (r: { qty: (number | null)[]; sales: (number | null)[] }) => (measure.value === 'sales' ? r.sales : r.qty);
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous year" :disabled="!shown || shown <= firstYear" @click="year = String(Number(shown) - 1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[80px] text-center font-medium tabular-nums">{{ shown || '…' }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next year" :disabled="!shown || shown >= thisMonth.slice(0, 4)" @click="year = String(Number(shown) + 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button class="btn btn-quiet btn-sm" :disabled="!data" @click="openForm('customer')"><Plus :size="16" :stroke-width="1.5" />Customer</button>
      <button class="btn btn-quiet btn-sm" :disabled="!data" @click="openForm('product')"><Plus :size="16" :stroke-width="1.5" />Product</button>
      <button class="btn btn-sm" :disabled="!data || shown > thisMonth.slice(0, 4)" @click="entering = true">Enter a month</button>
    </div>
  </div>

  <template v-if="data && customers && products && table">
    <!-- The one rich moment: the year's net sales and its months. -->
    <div class="card card-pad mb-4 grid gap-6 lg:grid-cols-[minmax(240px,1fr)_2fr]">
      <div class="flex flex-col">
        <p class="text-[13px] text-ink-2">B2B net sales {{ shown }}</p>
        <p class="mt-2 text-[40px] leading-none font-medium tabular-nums">
          <span class="mr-1.5 text-xl text-ink-2">SAR</span><NumberTicker :value="customers.totals.sales_total" :decimal-places="0" :duration="700" />
        </p>
        <p class="mt-2 text-[13px] text-ink-3">Excl. VAT{{ data.latest_in_year ? `, Jan to ${MONTHS[lastIndex!]}` : '' }}</p>
        <dl class="mt-auto grid grid-cols-3 gap-4 pt-6 text-sm">
          <div><dt class="text-[13px] text-ink-2">With VAT</dt><dd class="mt-1 font-medium tabular-nums">{{ cell(customers.totals.with_vat) }}</dd></div>
          <div><dt class="text-[13px] text-ink-2">Quantity</dt><dd class="mt-1 font-medium tabular-nums">{{ cell(customers.totals.qty_total) }}</dd></div>
          <div><dt class="text-[13px] text-ink-2">Customers buying</dt><dd class="mt-1 font-medium tabular-nums">{{ buying }}</dd></div>
        </dl>
      </div>
      <SalesBars :values="customers.totals.sales" :highlight="lastIndex" />
    </div>

    <p v-if="gaps.length" class="mb-4 rounded-lg bg-[#f2e5d2] px-4 py-3 text-sm text-tan-ink">
      The product and customer figures do not add up to the same total in {{ gaps.map(gapText).join(', ') }} (products minus customers).
      Both come from the same ERP report, so one of them needs correcting.
    </p>

    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div class="flex gap-1" role="group" aria-label="View">
        <button class="btn btn-sm" :class="view === 'customer' ? '' : 'btn-quiet'" :aria-pressed="view === 'customer'" @click="view = 'customer'">By customer</button>
        <button class="btn btn-sm" :class="view === 'product' ? '' : 'btn-quiet'" :aria-pressed="view === 'product'" @click="view = 'product'">By product</button>
      </div>
      <div class="flex gap-1" role="group" aria-label="Figures">
        <button class="btn btn-sm" :class="measure === 'sales' ? '' : 'btn-quiet'" :aria-pressed="measure === 'sales'" @click="measure = 'sales'">Net sales (SAR)</button>
        <button class="btn btn-sm" :class="measure === 'qty' ? '' : 'btn-quiet'" :aria-pressed="measure === 'qty'" @click="measure = 'qty'">Quantity</button>
      </div>
    </div>

    <div class="card overflow-x-auto">
      <table class="table min-w-[1500px]">
        <thead>
          <tr>
            <th class="sticky left-0 z-10 bg-card">{{ view === 'customer' ? 'Customer' : 'Product' }}</th>
            <th v-for="m in MONTHS" :key="m" class="text-right">{{ m }}</th>
            <th class="text-right">Total</th>
            <th class="text-right">% of total</th>
            <th v-if="view === 'customer' && measure === 'sales'" class="text-right">With VAT</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!table.rows.length"><td :colspan="16" class="text-ink-3">No {{ view }}s yet. Add one, then enter a month.</td></tr>
          <tr v-for="r in table.rows" :key="r.item.id" :class="[r.item.active ? '' : 'text-ink-3', view === 'customer' && drill === r.item.id ? 'bg-raised' : '']">
            <td class="sticky left-0 z-10 max-w-[300px] min-w-[240px]" :class="drill === r.item.id && view === 'customer' ? 'bg-raised' : 'bg-card'">
              <div class="group flex items-center gap-1.5">
                <button v-if="view === 'customer'" class="truncate text-left underline-offset-2 hover:underline" :title="r.item.name" @click="openCustomer(r.item.id)">{{ r.item.name }}</button>
                <span v-else class="truncate" :title="r.item.name">{{ r.item.name }}</span>
                <span v-if="!r.item.active" class="shrink-0 text-[13px]">· removed</span>
                <button class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" :aria-label="`Edit ${r.item.name}`" @click="openForm(view, r.item as Customer | Product)">
                  <Pencil :size="12" :stroke-width="1.5" />
                </button>
              </div>
              <p v-if="view === 'product'" class="text-xs text-ink-3">{{ (r.item as Product).category || 'No category' }}</p>
            </td>
            <td v-for="(v, i) in series(r)" :key="i" class="num" :class="v != null && v < 0 ? 'text-bad' : ''">{{ cell(v) }}</td>
            <td class="num font-medium">{{ cell(measure === 'sales' ? r.sales_total : r.qty_total) }}</td>
            <td class="num">{{ pct(measure === 'sales' ? r.sales_share : r.qty_share) }}</td>
            <td v-if="view === 'customer' && measure === 'sales'" class="num text-ink-2">{{ cell(r.with_vat) }}</td>
          </tr>
        </tbody>
        <tbody>
          <tr class="border-t-2 border-ink font-semibold">
            <td class="sticky left-0 z-10 bg-card">Grand total</td>
            <td v-for="(v, i) in series(table.totals)" :key="i" class="num">{{ cell(v) }}</td>
            <td class="num">{{ cell(measure === 'sales' ? table.totals.sales_total : table.totals.qty_total) }}</td>
            <td class="num">{{ pct((measure === 'sales' ? table.totals.sales_total : table.totals.qty_total) ? 1 : null) }}</td>
            <td v-if="view === 'customer' && measure === 'sales'" class="num">{{ cell(table.totals.with_vat) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="mt-2 text-[13px] text-ink-3">
      Net sales are in SAR excluding VAT; with VAT adds 15%. Minus figures are returns and credit notes.
      <template v-if="view === 'customer'">Choose a customer to see its products.</template>
    </p>

    <div id="b2b-lines" class="scroll-mt-4">
      <CustomerLines
        v-if="drill != null && view === 'customer'"
        :data="data"
        :customer-id="drill"
        :editable-to="editableTo"
        @close="drill = null"
        @reload="reload"
        @qty="applyQty"
        @line="applyLine"
      />
    </div>

    <EnterMonth v-if="entering" :data="data" :month="enterMonth" :editable-to="editableTo" @close="entering = false" @saved="applyFig" />
  </template>

  <Modal v-if="editing" :title="editing.id ? `Edit ${editing.name}` : `Add a ${editing.kind}`" @close="editing = null">
    <form @submit.prevent="saveForm">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="b2b-name">Name</label><input id="b2b-name" v-model="editing.name" class="input" required maxlength="200" /></div>
      <div class="field">
        <label class="label" for="b2b-erp">ERP name</label>
        <input id="b2b-erp" v-model="editing.erp_name" class="input" maxlength="300" />
        <p class="hint">Exactly as the ERP report spells it. Leave blank to use the name.</p>
      </div>
      <div v-if="editing.kind === 'product'" class="field">
        <label class="label" for="b2b-cat">Category</label>
        <input id="b2b-cat" v-model="editing.category" class="input" list="b2b-categories" maxlength="100" />
        <datalist id="b2b-categories"><option v-for="c in categories" :key="c" :value="c" /></datalist>
      </div>
      <div class="flex items-center justify-between gap-2">
        <div>
          <button v-if="editing.id && editing.active" type="button" class="btn btn-danger" :disabled="busy" @click="send({ active: false })">Remove</button>
          <button v-else-if="editing.id" type="button" class="btn btn-quiet" :disabled="busy" @click="send({ active: true })">Put back</button>
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
          <button class="btn" :disabled="busy">Save</button>
        </div>
      </div>
      <p v-if="editing.id && editing.active" class="mt-3 text-[13px] text-ink-3">Removing keeps its figures. It still shows in years where it has figures.</p>
    </form>
  </Modal>
</template>
