<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Copy, Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth, shiftMonth, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import LineChart from '@/components/LineChart.vue';
import Modal from '@/components/Modal.vue';
import NumCell from './NumCell.vue';
import {
  DAYS_PER_MONTH,
  MONTH_NAMES,
  hasData,
  invoiceTotals,
  lineAmounts,
  monthName,
  prevMonth,
  yearRows,
  yearSummary,
  type FinanceMonth,
  type InvoiceLine,
  type MonthField,
  type MonthsData,
} from './types';

const BASE = '/warehouse/finance';
const thisMonth = todayLocal().slice(0, 7);

const { data, error, reload } = useLoad(() => api<MonthsData>(`${BASE}/months`));

// ---------- year ----------
const year = ref<string | null>(null);
const filled = computed(() => (data.value?.months ?? []).filter(hasData));
watch(data, (d) => {
  if (d && !year.value) year.value = (filled.value.at(-1)?.month ?? thisMonth).slice(0, 4);
});
const shownYear = computed(() => year.value ?? thisMonth.slice(0, 4));
const firstYear = computed(() => filled.value[0]?.month.slice(0, 4) ?? shownYear.value);
const rows = computed(() => yearRows(data.value?.months ?? [], shownYear.value));
const sum = computed(() => yearSummary(rows.value));

const M = 1e6;
const chart = computed(() => ({
  stock: rows.value.map((r) => (r.input?.closing_stock == null ? null : r.input.closing_stock / M)),
  sales: rows.value.map((r) => (r.input?.sales == null ? null : r.input.sales / M)),
}));

const pct = (v: number | null, d = 1) => (v == null ? '—' : `${fmt(v * 100, d)}%`);
const signed = (v: number | null, d = 0) => (v == null ? '—' : `${v > 0 ? '+' : ''}${fmt(v, d)}`);

// ---------- saving one input ----------
const saveError = ref<string | null>(null);
const savedAt = ref<string | null>(null);
function upsert(row: FinanceMonth) {
  if (!data.value) return;
  const i = data.value.months.findIndex((m) => m.month === row.month);
  if (i >= 0) data.value.months[i] = row;
  else data.value.months = [...data.value.months, row].sort((a, b) => a.month.localeCompare(b.month));
}
async function save(month: string, field: MonthField | 'note', value: number | string | null) {
  saveError.value = null;
  try {
    const r = await api<{ month: FinanceMonth }>(`${BASE}/months/${month}`, { method: 'PUT', body: { [field]: value } });
    upsert(r.month);
    savedAt.value = month;
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}

// ---------- invoice lines ----------
const invMonth = ref<string | null>(null);
// Follows the year: the latest month of the year with invoice lines, else with any data.
watch(year, () => {
  if (!data.value || !year.value) return;
  if (invMonth.value?.startsWith(year.value)) return;
  const inYear = (m: string) => m.startsWith(year.value!);
  invMonth.value =
    data.value.line_months.filter((l) => inYear(l.month)).at(-1)?.month ??
    filled.value.filter((m) => inYear(m.month)).at(-1)?.month ??
    `${year.value}-01`;
});
const lines = useLoad(
  () => (invMonth.value ? api<{ lines: InvoiceLine[] }>(`${BASE}/lines?month=${invMonth.value}`) : Promise.resolve({ lines: [] })),
  [invMonth],
);
const lineList = computed(() => lines.data.value?.lines ?? []);
const totals = computed(() => invoiceTotals(lineList.value));
const invInput = computed(() => data.value?.months.find((m) => m.month === invMonth.value) ?? null);
const prevHasLines = computed(() => !!invMonth.value && (data.value?.line_months ?? []).some((l) => l.month === prevMonth(invMonth.value!)));
const costMatches = computed(() => invInput.value?.logistics_cost != null && Math.abs(invInput.value.logistics_cost - totals.value.ex_vat) < 0.005);

function goInvoice(n: number) {
  invMonth.value = shiftMonth(invMonth.value!, n);
}

const busy = ref(false);
const formError = ref<string | null>(null);
async function run(fn: () => Promise<unknown>) {
  busy.value = true;
  formError.value = null;
  saveError.value = null;
  try {
    await fn();
    return true;
  } catch (e) {
    formError.value = (e as Error).message;
    return false;
  } finally {
    busy.value = false;
  }
}
const refresh = () => Promise.all([lines.reload(), reload()]);

const editing = ref<{ id?: number; description: string; branches: string; trips: string; unit_price: string } | null>(null);
function openLine(l?: InvoiceLine) {
  formError.value = null;
  editing.value = l
    ? { id: l.id, description: l.description, branches: l.branches == null ? '' : String(l.branches), trips: String(l.trips), unit_price: String(l.unit_price) }
    : { description: '', branches: '', trips: '1', unit_price: '' };
}
const preview = computed(() => {
  const t = Number(editing.value?.trips);
  const p = Number(editing.value?.unit_price);
  return Number.isFinite(t) && Number.isFinite(p) && editing.value?.unit_price !== '' ? lineAmounts({ trips: t, unit_price: p }) : null;
});
async function saveLine() {
  const l = editing.value!;
  const b = { description: l.description, branches: l.branches, trips: l.trips, unit_price: l.unit_price };
  const ok = await run(() =>
    l.id ? api(`${BASE}/lines/${l.id}`, { method: 'PATCH', body: b }) : api(`${BASE}/lines`, { body: { ...b, month: invMonth.value } }),
  );
  if (ok) {
    editing.value = null;
    refresh();
  }
}
const removing = ref<InvoiceLine | null>(null);
async function removeLine() {
  if (await run(() => api(`${BASE}/lines/${removing.value!.id}`, { method: 'DELETE' }))) {
    removing.value = null;
    refresh();
  }
}
async function copyPrevious() {
  if (await run(() => api(`${BASE}/lines/copy`, { body: { month: invMonth.value } }))) refresh();
}
async function useAsCost() {
  await run(async () => {
    const r = await api<{ month: FinanceMonth }>(`${BASE}/months/${invMonth.value}/use-invoice`, { method: 'POST' });
    upsert(r.month);
  });
}
</script>

<template>
  <ErrorBox :error="error ?? saveError ?? (editing || removing ? null : formError)" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous year" :disabled="shownYear <= firstYear" @click="year = String(Number(shownYear) - 1)">
        <ChevronLeft :size="16" :stroke-width="1.5" />
      </button>
      <p class="min-w-[80px] text-center font-medium tabular-nums">{{ shownYear }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next year" :disabled="shownYear >= thisMonth.slice(0, 4)" @click="year = String(Number(shownYear) + 1)">
        <ChevronRight :size="16" :stroke-width="1.5" />
      </button>
    </div>
    <p class="text-ink-2">
      Figures in SAR. Changes save when you leave a field.
      <span v-if="savedAt" class="text-ink-3">Saved {{ fmtMonth(savedAt) }}.</span>
    </p>
  </div>

  <!-- The one rich moment: closing stock value through the year, against sales -->
  <div class="card card-pad mb-6">
    <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="font-semibold">Closing stock value and sales, {{ shownYear }}</h2>
      <p class="text-[13px] text-ink-2">
        Average stock {{ sum.closing_stock_avg == null ? '—' : `${fmt(sum.closing_stock_avg / M, 1)}M` }}
        · {{ pct(sum.stock_pct_avg) }} of sales
      </p>
    </div>
    <LineChart :labels="MONTH_NAMES" :main="chart.stock" :compare="chart.sales" main-label="Closing stock value" compare-label="Sales" unit="M SAR" :height="240" />
  </div>

  <h2 class="mb-3 text-[17px] font-semibold">Logistics cost vs sales and budget</h2>
  <div class="card mb-8 overflow-x-auto">
    <table class="table min-w-[1480px]">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 w-16 bg-card">Month</th>
          <th class="text-right">Sales</th>
          <th class="text-right">Logistics cost</th>
          <th class="text-right">% of sales</th>
          <th class="text-right">Shipping cost</th>
          <th class="text-right">All costs % of sales</th>
          <th class="text-right">Old budget</th>
          <th class="text-right">Approved budget</th>
          <th class="text-right">Variance</th>
          <th class="text-right">Utilisation</th>
          <th class="text-right">Branches</th>
          <th class="text-right">Cost per branch</th>
          <th class="text-right">Per day</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.month">
          <td class="sticky left-0 z-10 bg-card font-medium">{{ monthName(r.month) }}</td>
          <td><NumCell :value="r.input?.sales ?? null" :label="`Sales ${r.month}`" @save="save(r.month, 'sales', $event)" /></td>
          <td><NumCell :value="r.input?.logistics_cost ?? null" :label="`Logistics cost ${r.month}`" @save="save(r.month, 'logistics_cost', $event)" /></td>
          <td class="num">{{ pct(r.stats.logistics_pct, 2) }}</td>
          <td><NumCell :value="r.input?.ship_cost ?? null" :label="`Shipping cost ${r.month}`" @save="save(r.month, 'ship_cost', $event)" /></td>
          <td class="num">{{ pct(r.stats.total_pct, 2) }}</td>
          <td><NumCell :value="r.input?.budget_old ?? null" :label="`Old budget ${r.month}`" @save="save(r.month, 'budget_old', $event)" /></td>
          <td><NumCell :value="r.input?.budget_new ?? null" :label="`Approved budget ${r.month}`" @save="save(r.month, 'budget_new', $event)" /></td>
          <td class="num" :class="(r.stats.variance ?? 0) > 0 ? 'text-bad' : ''">{{ signed(r.stats.variance) }}</td>
          <td class="num" :class="(r.stats.utilisation ?? 0) > 1 ? 'text-bad' : ''" :title="r.stats.utilisation_old == null ? undefined : `Of old budget: ${pct(r.stats.utilisation_old)}`">
            {{ pct(r.stats.utilisation) }}
          </td>
          <td class="w-24"><NumCell :value="r.input?.branches ?? null" integer :label="`Branches ${r.month}`" @save="save(r.month, 'branches', $event)" /></td>
          <td class="num">{{ fmt(r.stats.cost_per_branch) }}</td>
          <td class="num">{{ fmt(r.stats.cost_per_branch_day) }}</td>
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink">
          <td class="sticky left-0 z-10 bg-card font-semibold">Average</td>
          <td class="num font-medium">{{ fmt(sum.sales_avg) }}</td>
          <td class="num font-medium">{{ fmt(sum.logistics_avg) }}</td>
          <td class="num font-medium">{{ pct(sum.logistics_pct_avg, 2) }}</td>
          <td class="num font-medium">{{ fmt(sum.ship_avg) }}</td>
          <td class="num font-medium">{{ pct(sum.total_pct_avg, 2) }}</td>
          <td />
          <td />
          <td />
          <td class="num font-medium">{{ pct(sum.utilisation_avg) }}</td>
          <td />
          <td class="num font-medium">{{ fmt(sum.cost_per_branch_avg) }}</td>
          <td class="num font-medium">{{ fmt(sum.cost_per_branch_day_avg) }}</td>
        </tr>
        <tr>
          <td class="sticky left-0 z-10 bg-card font-semibold">Total</td>
          <td class="num font-medium">{{ fmt(sum.sales_total) }}</td>
          <td class="num font-medium">{{ fmt(sum.logistics_total) }}</td>
          <td />
          <td />
          <td />
          <td class="num font-medium">{{ fmt(sum.budget_old_total) }}</td>
          <td class="num font-medium">{{ fmt(sum.budget_new_total) }}</td>
          <td class="num font-medium" :class="(sum.variance_total ?? 0) > 0 ? 'text-bad' : ''">{{ signed(sum.variance_total) }}</td>
          <td colspan="4" />
        </tr>
      </tbody>
    </table>
  </div>
  <p class="-mt-6 mb-8 text-xs text-ink-3">
    Variance is actual minus approved budget, so a positive figure is over budget. Cost per branch per day divides the month by {{ DAYS_PER_MONTH }}, as the sheet does.
  </p>

  <h2 class="mb-3 text-[17px] font-semibold">Closing stock value</h2>
  <div class="card mb-8 overflow-x-auto">
    <table class="table min-w-[1180px]">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 w-16 bg-card">Month</th>
          <th class="text-right">Closing stock value</th>
          <th class="text-right">Change vs previous month</th>
          <th class="text-right">% growth</th>
          <th class="text-right">Stock % of sales</th>
          <th class="text-right">Purchases</th>
          <th class="text-right">COGS</th>
          <th class="text-right">Turns</th>
          <th class="w-[28%]">Notes</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.month">
          <td class="sticky left-0 z-10 bg-card font-medium">{{ monthName(r.month) }}</td>
          <td><NumCell :value="r.input?.closing_stock ?? null" :label="`Closing stock value ${r.month}`" @save="save(r.month, 'closing_stock', $event)" /></td>
          <td class="num" :class="(r.stats.stock_change ?? 0) < 0 ? 'text-ink-2' : ''">{{ signed(r.stats.stock_change) }}</td>
          <td class="num">{{ r.stats.stock_growth == null ? '—' : `${r.stats.stock_growth > 0 ? '+' : ''}${pct(r.stats.stock_growth)}` }}</td>
          <td class="num">{{ pct(r.stats.stock_pct) }}</td>
          <td><NumCell :value="r.input?.purchases ?? null" :label="`Purchases ${r.month}`" @save="save(r.month, 'purchases', $event)" /></td>
          <td class="num">{{ fmt(r.stats.cogs) }}</td>
          <td class="num">{{ fmt(r.stats.turnover, 2) }}</td>
          <td>
            <input
              :value="r.input?.note ?? ''"
              class="input h-8 px-2 text-sm"
              maxlength="500"
              :aria-label="`Notes ${r.month}`"
              @change="save(r.month, 'note', ($event.target as HTMLInputElement).value)"
            />
          </td>
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink">
          <td class="sticky left-0 z-10 bg-card font-semibold">Year</td>
          <td class="num font-medium" title="Average">{{ fmt(sum.closing_stock_avg) }}</td>
          <td />
          <td />
          <td class="num font-medium" title="Average">{{ pct(sum.stock_pct_avg) }}</td>
          <td class="num font-medium" title="Total">{{ fmt(sum.purchases_total) }}</td>
          <td class="num font-medium" title="Total">{{ fmt(sum.cogs_total) }}</td>
          <td class="num font-medium" title="Total of the monthly turns">{{ fmt(sum.turns_total, 2) }}</td>
          <td class="text-[13px] text-ink-3">Average stock and % of sales; total purchases, COGS and turns</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="-mt-6 mb-8 text-xs text-ink-3">
    January is compared with the December before. Turns: COGS (previous closing stock + purchases − closing stock) ÷ average of the two closing stocks.
  </p>

  <!-- The month's logistics invoice (the contractor's lines) -->
  <div v-if="invMonth" class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <h2 class="mr-2 text-[17px] font-semibold">Logistics invoice</h2>
      <button class="btn btn-quiet btn-sm" aria-label="Previous month" @click="goInvoice(-1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[140px] text-center font-medium">{{ fmtMonth(invMonth) }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next month" :disabled="invMonth >= thisMonth" @click="goInvoice(1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button v-if="!lineList.length && prevHasLines" class="btn btn-quiet btn-sm" :disabled="busy" @click="copyPrevious">
        <Copy :size="16" :stroke-width="1.5" />Copy lines from {{ fmtMonth(prevMonth(invMonth)) }}
      </button>
      <button class="btn btn-quiet btn-sm" @click="openLine()"><Plus :size="16" :stroke-width="1.5" />Add line</button>
    </div>
  </div>
  <ErrorBox v-if="lines.error.value" :error="lines.error.value" />
  <div v-if="invMonth" class="card overflow-x-auto">
    <table class="table min-w-[1040px]">
      <thead>
        <tr>
          <th class="w-10">#</th>
          <th>Description</th>
          <th class="text-right">Branches</th>
          <th class="text-right">Trucks / trips</th>
          <th class="text-right">Price per truck</th>
          <th class="text-right">Cost excl. VAT</th>
          <th class="text-right">VAT 15%</th>
          <th class="text-right">Cost incl. VAT</th>
          <th class="w-20" />
        </tr>
      </thead>
      <tbody>
        <tr v-if="!lineList.length">
          <td colspan="9" class="py-6 text-center text-ink-3">No invoice lines for {{ fmtMonth(invMonth) }}</td>
        </tr>
        <tr v-for="(l, i) in lineList" :key="l.id">
          <td class="tabular-nums text-ink-3">{{ i + 1 }}</td>
          <td>
            <button class="group flex items-center gap-1.5 text-left" @click="openLine(l)">
              {{ l.description }}<Pencil :size="12" :stroke-width="1.5" class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          </td>
          <td class="num">{{ fmt(l.branches) }}</td>
          <td class="num">{{ fmt(l.trips, Number.isInteger(l.trips) ? 0 : 2) }}</td>
          <td class="num">{{ fmt(l.unit_price, Number.isInteger(l.unit_price) ? 0 : 2) }}</td>
          <td class="num">{{ fmt(lineAmounts(l).ex_vat, 2) }}</td>
          <td class="num">{{ fmt(lineAmounts(l).vat, 2) }}</td>
          <td class="num">{{ fmt(lineAmounts(l).inc_vat, 2) }}</td>
          <td class="pl-0 text-right">
            <button
              class="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-bad focus-visible:outline-2 focus-visible:outline-good"
              :aria-label="`Delete line ${i + 1}`"
              :title="`Delete line ${i + 1}`"
              @click="formError = null; removing = l"
            >
              <Trash2 :size="14" :stroke-width="1.5" />
            </button>
          </td>
        </tr>
      </tbody>
      <tbody v-if="lineList.length">
        <tr class="border-t-2 border-ink">
          <td />
          <td class="font-semibold">Total</td>
          <td />
          <td class="num font-medium">{{ fmt(totals.trips) }}</td>
          <td />
          <td class="num font-semibold">{{ fmt(totals.ex_vat, 2) }}</td>
          <td class="num font-medium">{{ fmt(totals.vat, 2) }}</td>
          <td class="num font-medium">{{ fmt(totals.inc_vat, 2) }}</td>
          <td />
        </tr>
      </tbody>
    </table>
    <div v-if="lineList.length" class="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
      <p class="text-[13px] text-ink-2">
        Logistics cost for {{ fmtMonth(invMonth) }}:
        <span class="font-medium tabular-nums text-ink">{{ invInput?.logistics_cost == null ? 'not entered' : fmt(invInput.logistics_cost, 2) }}</span>
        <span v-if="costMatches" class="ml-2 badge badge-good">Matches the invoice</span>
      </p>
      <button class="btn btn-sm" :disabled="busy || costMatches" @click="useAsCost">Use as logistics cost</button>
    </div>
  </div>

  <Modal v-if="editing" :title="editing.id ? 'Edit invoice line' : `Add invoice line, ${fmtMonth(invMonth!)}`" @close="editing = null">
    <form @submit.prevent="saveLine">
      <ErrorBox :error="formError" />
      <div class="field">
        <label class="label" for="ld">Description</label>
        <input id="ld" v-model="editing.description" class="input" required maxlength="300" placeholder="Truck, from, to" />
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div class="field"><label class="label" for="lb">Branches</label><input id="lb" v-model="editing.branches" class="input tabular-nums" inputmode="numeric" /></div>
        <div class="field"><label class="label" for="lt">Trucks / trips</label><input id="lt" v-model="editing.trips" class="input tabular-nums" inputmode="decimal" required /></div>
        <div class="field"><label class="label" for="lp">Price per truck</label><input id="lp" v-model="editing.unit_price" class="input tabular-nums" inputmode="decimal" required /></div>
      </div>
      <p class="mb-4 text-[13px] text-ink-3 tabular-nums">
        <template v-if="preview">Excl. VAT {{ fmt(preview.ex_vat, 2) }} · VAT {{ fmt(preview.vat, 2) }} · Incl. VAT {{ fmt(preview.inc_vat, 2) }}</template>
        <template v-else>Cost excl. VAT is trucks or trips times the price, plus 15% VAT</template>
      </p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="removing" title="Delete invoice line" @close="removing = null">
    <ErrorBox :error="formError" />
    <p class="mb-2 text-ink-2">{{ removing.description }}</p>
    <p class="text-ink-2">Excl. VAT {{ fmt(lineAmounts(removing).ex_vat, 2) }}. The month's logistics cost stays as it is until you use the new total.</p>
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="removeLine">{{ busy ? 'Deleting…' : 'Delete' }}</button>
    </div>
  </Modal>
</template>
