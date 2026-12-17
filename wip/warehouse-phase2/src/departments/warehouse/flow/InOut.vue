<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth, shiftMonth, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import NumCell from '../finance/NumCell.vue';
import {
  DAYS_PER_MONTH, DEFAULT_STAFFING, byRegion, flowTotals, monthly, net, pct, productivity,
  type FlowRow, type InOutData, type Staffing,
} from './types';

const thisMonth = todayLocal().slice(0, 7);
const month = ref(''); // blank: the API picks the latest month with data
const { data, error, reload } = useLoad(() => api<InOutData>(`/warehouse/flow/inout${month.value ? `?month=${month.value}` : ''}`), [month]);
const shown = computed(() => data.value?.month ?? '');

type Field = 'served_branches' | 'daily_deliveries' | 'out_cartons' | 'in_cartons' | 'out_pallets' | 'in_pallets' | 'cartons_pct' | 'pallets_pct' | 'note';
const FIELDS: Field[] = ['served_branches', 'daily_deliveries', 'out_cartons', 'in_cartons', 'out_pallets', 'in_pallets', 'cartons_pct', 'pallets_pct', 'note'];

const lines = computed(() => {
  const d = data.value;
  if (!d) return [];
  const byId = new Map(d.rows.map((r) => [r.warehouse_id, r]));
  return byRegion(d.warehouses).map((w) => ({ warehouse: w, row: byId.get(w.id) ?? null }));
});
const firstOfRegion = (i: number) => i === 0 || lines.value[i - 1].warehouse.region !== lines.value[i].warehouse.region;
const regionSize = (region: string) => lines.value.filter((l) => l.warehouse.region === region).length;
const totals = computed(() => flowTotals(data.value?.rows ?? []));
const perMonth = computed(() => monthly(totals.value));

const staffingEntered = computed(() => data.value?.staffing ?? null);
const staffing = ref<Staffing>({ ...DEFAULT_STAFFING });
watch(data, (d) => {
  const s = d?.staffing;
  staffing.value = s ? { wh_workers: s.wh_workers, helpers: s.helpers, shift_hours: s.shift_hours, receiving_hours: s.receiving_hours, picking_hours: s.picking_hours, target_cph: s.target_cph } : { ...DEFAULT_STAFFING };
});
const prod = computed(() => productivity(totals.value, staffing.value));

const saveError = ref<string | null>(null);
async function saveRow(warehouseId: number, row: FlowRow | null, field: Field, value: number | string | null) {
  saveError.value = null;
  const body: Record<string, unknown> = Object.fromEntries(FIELDS.map((f) => [f, row ? row[f] : null]));
  body[field] = value;
  try {
    await api(`/warehouse/flow/inout/${shown.value}/${warehouseId}`, { method: 'PUT', body });
    reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}
const typedPct = (v: number | null | undefined) => (v == null ? null : +(v * 100).toFixed(6));
const fromPct = (v: number | null) => (v == null ? null : +(v / 100).toFixed(8));

async function saveStaffing(field: keyof Staffing, value: number | null) {
  saveError.value = null;
  if (value == null) return (saveError.value = 'Staffing figures cannot be blank.');
  const s = data.value?.staffing;
  const body = {
    ...staffing.value,
    [field]: value,
    cartons_pct_total: s?.month === shown.value ? s.cartons_pct_total : null,
    pallets_pct_total: s?.month === shown.value ? s.pallets_pct_total : null,
  };
  try {
    await api(`/warehouse/flow/staffing/${shown.value}`, { method: 'PUT', body });
    reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}
async function saveTotalPct(field: 'cartons_pct_total' | 'pallets_pct_total', value: number | null) {
  const s = data.value?.staffing;
  saveError.value = null;
  try {
    await api(`/warehouse/flow/staffing/${shown.value}`, {
      method: 'PUT',
      body: {
        ...staffing.value,
        cartons_pct_total: s?.month === shown.value ? s.cartons_pct_total : null,
        pallets_pct_total: s?.month === shown.value ? s.pallets_pct_total : null,
        [field]: fromPct(value),
      },
    });
    reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}
const totalPct = (field: 'cartons_pct_total' | 'pallets_pct_total') => {
  const s = data.value?.staffing;
  return s?.month === shown.value ? typedPct(s[field]) : null;
};

const STAFF: { key: keyof Staffing; label: string; integer?: boolean }[] = [
  { key: 'wh_workers', label: 'Warehouse workers', integer: true },
  { key: 'helpers', label: 'Delivery helpers', integer: true },
  { key: 'shift_hours', label: 'Productive hours a shift' },
  { key: 'receiving_hours', label: 'Receiving hours' },
  { key: 'picking_hours', label: 'Picking hours' },
  { key: 'target_cph', label: 'Target cartons per hour' },
];
const cph = (v: number | null) => fmt(v, 2);
</script>

<template>
  <ErrorBox :error="error ?? saveError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous month" :disabled="!shown" @click="month = shiftMonth(shown, -1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[160px] text-center font-medium">{{ shown ? fmtMonth(shown) : '…' }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next month" :disabled="!shown || shown >= thisMonth" @click="month = shiftMonth(shown, 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <p class="text-ink-2">Enter an average day for the month. Changes save when you leave a cell.</p>
  </div>

  <div v-if="data" class="card mb-8 overflow-x-auto">
    <table class="table min-w-[1400px]">
      <thead>
        <tr>
          <th rowspan="2">Region</th><th rowspan="2">Warehouse</th><th rowspan="2" class="text-right">Served branches</th><th rowspan="2" class="text-right">Daily delivery</th>
          <th colspan="4" class="text-center">Cartons a day</th><th colspan="4" class="text-center">Pallets a day</th><th rowspan="2">Note</th>
        </tr>
        <tr>
          <th class="text-right">OUT</th><th class="text-right">IN</th><th class="text-right">Cartons %</th><th class="text-right">Net</th>
          <th class="text-right">OUT</th><th class="text-right">IN</th><th class="text-right">Pallets %</th><th class="text-right">Net</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(l, i) in lines" :key="l.warehouse.id">
          <td v-if="firstOfRegion(i)" :rowspan="regionSize(l.warehouse.region)" class="align-top pt-3 text-[13px] text-ink-2">{{ l.warehouse.region }}</td>
          <td class="whitespace-nowrap">{{ l.warehouse.name }}</td>
          <td class="px-1"><NumCell :value="l.row?.served_branches ?? null" integer :label="`${l.warehouse.name} served branches`" @save="saveRow(l.warehouse.id, l.row, 'served_branches', $event)" /></td>
          <td class="px-1"><NumCell :value="l.row?.daily_deliveries ?? null" :label="`${l.warehouse.name} daily delivery`" @save="saveRow(l.warehouse.id, l.row, 'daily_deliveries', $event)" /></td>
          <td class="px-1"><NumCell :value="l.row?.out_cartons ?? null" :label="`${l.warehouse.name} OUT cartons`" @save="saveRow(l.warehouse.id, l.row, 'out_cartons', $event)" /></td>
          <td class="px-1"><NumCell :value="l.row?.in_cartons ?? null" :label="`${l.warehouse.name} IN cartons`" @save="saveRow(l.warehouse.id, l.row, 'in_cartons', $event)" /></td>
          <td class="px-1"><NumCell :value="typedPct(l.row?.cartons_pct)" :label="`${l.warehouse.name} cartons %`" @save="saveRow(l.warehouse.id, l.row, 'cartons_pct', fromPct($event))" /></td>
          <td class="num" :class="(net(l.row?.in_cartons ?? null, l.row?.out_cartons ?? null) ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(net(l.row?.in_cartons ?? null, l.row?.out_cartons ?? null)) }}</td>
          <td class="px-1"><NumCell :value="l.row?.out_pallets ?? null" :label="`${l.warehouse.name} OUT pallets`" @save="saveRow(l.warehouse.id, l.row, 'out_pallets', $event)" /></td>
          <td class="px-1"><NumCell :value="l.row?.in_pallets ?? null" :label="`${l.warehouse.name} IN pallets`" @save="saveRow(l.warehouse.id, l.row, 'in_pallets', $event)" /></td>
          <td class="px-1"><NumCell :value="typedPct(l.row?.pallets_pct)" :label="`${l.warehouse.name} pallets %`" @save="saveRow(l.warehouse.id, l.row, 'pallets_pct', fromPct($event))" /></td>
          <td class="num" :class="(net(l.row?.in_pallets ?? null, l.row?.out_pallets ?? null) ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(net(l.row?.in_pallets ?? null, l.row?.out_pallets ?? null)) }}</td>
          <td class="px-1">
            <input
              :value="l.row?.note ?? ''"
              class="input h-8 w-[180px] px-2 text-sm"
              maxlength="200"
              :aria-label="`${l.warehouse.name} note`"
              @change="saveRow(l.warehouse.id, l.row, 'note', ($event.target as HTMLInputElement).value)"
            />
          </td>
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink font-semibold">
          <td colspan="2">Total (daily average)</td>
          <td class="num">{{ fmt(totals.served_branches) }}</td>
          <td class="num">{{ fmt(totals.daily_deliveries) }}</td>
          <td class="num">{{ fmt(totals.out_cartons) }}</td>
          <td class="num">{{ fmt(totals.in_cartons) }}</td>
          <td class="px-1 font-normal"><NumCell :value="totalPct('cartons_pct_total')" label="Total cartons %" @save="saveTotalPct('cartons_pct_total', $event)" /></td>
          <td class="num">{{ fmt(totals.net_cartons) }}</td>
          <td class="num">{{ fmt(totals.out_pallets) }}</td>
          <td class="num">{{ fmt(totals.in_pallets) }}</td>
          <td class="px-1 font-normal"><NumCell :value="totalPct('pallets_pct_total')" label="Total pallets %" @save="saveTotalPct('pallets_pct_total', $event)" /></td>
          <td class="num">{{ fmt(totals.net_pallets) }}</td>
          <td />
        </tr>
        <tr class="font-semibold">
          <td colspan="4">Total (monthly, × {{ DAYS_PER_MONTH }})</td>
          <td class="num">{{ fmt(perMonth.out_cartons) }}</td>
          <td class="num">{{ fmt(perMonth.in_cartons) }}</td>
          <td />
          <td class="num">{{ fmt(perMonth.net_cartons) }}</td>
          <td class="num">{{ fmt(perMonth.out_pallets) }}</td>
          <td class="num">{{ fmt(perMonth.in_pallets) }}</td>
          <td />
          <td class="num">{{ fmt(perMonth.net_pallets) }}</td>
          <td />
        </tr>
      </tbody>
    </table>
  </div>

  <template v-if="data">
    <h2 class="mb-3 text-[17px] font-semibold">Productivity</h2>
    <div class="mb-4 grid gap-4 lg:grid-cols-[320px_1fr]">
      <div class="card card-pad">
        <p class="mb-3 text-[13px] text-ink-2">
          Staffing for {{ fmtMonth(shown) }}
          <span v-if="!staffingEntered" class="text-ink-3">· not entered, showing the sheet's figures</span>
          <span v-else-if="staffingEntered.month !== shown" class="text-ink-3">· carried from {{ fmtMonth(staffingEntered.month) }}</span>
        </p>
        <div v-for="f in STAFF" :key="f.key" class="mb-2 grid grid-cols-[1fr_110px] items-center gap-3 text-sm">
          <span class="text-ink-2">{{ f.label }}</span>
          <NumCell :value="staffing[f.key]" :integer="f.integer" :decimals="f.integer ? 0 : 1" :label="f.label" @save="saveStaffing(f.key, $event)" />
        </div>
      </div>
      <div class="card card-pad">
        <div class="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p class="text-[13px] text-ink-2">Warehouse workers, cartons per labour hour</p>
            <p class="mt-2 text-[44px] leading-none font-medium tabular-nums">
              <template v-if="prod.warehouseWorkers == null">—</template>
              <template v-else><NumberTicker :value="prod.warehouseWorkers" :decimal-places="1" :duration="700" /></template>
            </p>
            <p class="mt-2 text-[13px] text-ink-3">Receiving, picking and putaway. Target {{ fmt(staffing.target_cph) }}, {{ pct(prod.performance.warehouse.pct) }} of target</p>
          </div>
          <div class="flex gap-8 text-sm">
            <div><p class="text-[13px] text-ink-2">Only picking</p><p class="mt-1 text-2xl font-medium tabular-nums">{{ fmt(prod.pickingOnly, 1) }}</p></div>
            <div><p class="text-[13px] text-ink-2">Total network</p><p class="mt-1 text-2xl font-medium tabular-nums">{{ fmt(prod.totalNetwork, 1) }}</p></div>
          </div>
        </div>
        <table class="table mt-5">
          <thead><tr><th>Scope</th><th class="text-right">Actual</th><th class="text-right">Target</th><th class="text-right">%</th></tr></thead>
          <tbody>
            <tr><td>Only picking, cartons per hour</td><td class="num">{{ cph(prod.performance.picking.actual) }}</td><td class="num">{{ fmt(prod.performance.picking.target) }}</td><td class="num">{{ pct(prod.performance.picking.pct) }}</td></tr>
            <tr><td>Warehouse workers, cartons per hour</td><td class="num">{{ cph(prod.performance.warehouse.actual) }}</td><td class="num">{{ fmt(prod.performance.warehouse.target) }}</td><td class="num">{{ pct(prod.performance.warehouse.pct) }}</td></tr>
            <tr class="font-semibold"><td>Average</td><td class="num">{{ cph(prod.performance.average.actual) }}</td><td class="num">{{ fmt(prod.performance.average.target) }}</td><td class="num">{{ pct(prod.performance.average.pct) }}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid gap-4 lg:grid-cols-2">
      <div class="card overflow-x-auto">
        <p class="px-5 pt-4 text-[13px] font-medium text-ink-2">Warehouse and delivery, daily</p>
        <table class="table">
          <thead><tr><th /><th class="text-right">People</th><th class="text-right">IN</th><th class="text-right">OUT</th><th class="text-right">Total</th><th class="text-right">Hours</th><th class="text-right">Cartons / hour</th></tr></thead>
          <tbody>
            <tr v-for="[label, l] in ([['Warehouse workers', prod.daily.workers], ['Delivery helpers', prod.daily.helpers], ['Total network', prod.daily.network]] as const)" :key="label" :class="label === 'Total network' ? 'font-semibold' : ''">
              <td>{{ label }}</td><td class="num">{{ fmt(l.people) }}</td><td class="num">{{ fmt(l.in) }}</td><td class="num">{{ fmt(l.out) }}</td>
              <td class="num">{{ fmt(l.total) }}</td><td class="num">{{ fmt(l.hours) }}</td><td class="num">{{ cph(l.cph) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="px-5 pb-4 text-[13px] text-ink-3">As in the sheet, the network row counts OUT cartons for both workers and helpers.</p>
      </div>
      <div class="card overflow-x-auto">
        <p class="px-5 pt-4 text-[13px] font-medium text-ink-2">Warehouse only</p>
        <table class="table">
          <thead><tr><th /><th class="text-right">Cartons</th><th class="text-right">Workers</th><th class="text-right">Hours</th><th class="text-right">Total hours</th><th class="text-right">Cartons / hour</th></tr></thead>
          <tbody>
            <tr v-for="[label, l] in ([['IN (receiving)', prod.final.receiving], ['OUT (picking)', prod.final.picking], ['Total daily', prod.final.total]] as const)" :key="label" :class="label === 'Total daily' ? 'font-semibold' : ''">
              <td>{{ label }}</td><td class="num">{{ fmt(l.cartons) }}</td><td class="num">{{ fmt(l.workers) }}</td><td class="num">{{ fmt(l.hours, 1) }}</td>
              <td class="num">{{ fmt(l.totalHours) }}</td><td class="num">{{ cph(l.cph) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </template>
</template>
