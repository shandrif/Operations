<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { usePoll, useLoad } from '@/load';
import { addDays, fmt, fmtDay, todayLocal, weekLabel, weekday } from '@/format';
import { weekStart } from '../../../worker/roastery-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import { shipmentStats, sumShipments, type Shipment, type Warehouse } from './types';

const sunday = ref(weekStart(todayLocal()));
const days = computed(() => Array.from({ length: 7 }, (_, i) => addDays(sunday.value, i)));
const { data, error, reload } = useLoad(
  () => api<{ warehouses: Warehouse[]; shipments: Shipment[] }>(`/warehouse/shipments?from=${sunday.value}&to=${addDays(sunday.value, 6)}`),
  [sunday],
);
usePoll(reload);

const pct = (v: number | null) => (v == null ? '—' : `${fmt(v * 100)}%`);

// The daily on-time table: all warehouses together, one row per day.
const daily = computed(() =>
  days.value.map((d) => {
    const rows = (data.value?.shipments ?? []).filter((s) => s.date === d);
    const t = sumShipments(rows);
    return { date: d, reported: rows.length, ...t, ...shipmentStats(t) };
  }),
);
const week = computed(() => {
  const t = sumShipments(daily.value);
  return { ...t, ...shipmentStats(t) };
});

// The weekly table per warehouse, with every emergency reason of the week.
const byWarehouse = computed(() =>
  (data.value?.warehouses ?? []).map((w) => {
    const rows = (data.value?.shipments ?? []).filter((s) => s.warehouse_id === w.id);
    const t = sumShipments(rows);
    const reasons = [...new Set(rows.map((r) => r.reason).filter(Boolean))];
    const missing = days.value.filter((d) => d <= todayLocal() && !rows.some((r) => r.date === d));
    return { ...w, ...t, ...shipmentStats(t), reasons, missing };
  }),
);
const total = computed(() => (data.value?.warehouses ?? []).length);
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous week" @click="sunday = addDays(sunday, -7)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[220px] text-center font-medium">{{ weekLabel(sunday, true) }} · {{ fmtDay(sunday) }} – {{ fmtDay(addDays(sunday, 6)) }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next week" :disabled="addDays(sunday, 7) > todayLocal()" @click="sunday = addDays(sunday, 7)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <p class="text-ink-2">Each warehouse enters its day through the count link</p>
  </div>

  <h2 class="mb-3 text-[17px] font-semibold">On-time shipments by day</h2>
  <div class="card mb-8 overflow-x-auto">
    <table class="table min-w-[760px]">
      <thead>
        <tr><th>Date</th><th class="text-right">Total orders</th><th class="text-right">Shipped on time</th><th class="text-right">%</th><th class="text-right">Not on time</th><th class="text-right">%</th><th class="text-right">Emergency</th><th class="text-right">Reported</th></tr>
      </thead>
      <tbody>
        <tr v-for="d in daily" :key="d.date" :class="d.date > todayLocal() ? 'text-ink-3' : ''">
          <td class="tabular-nums">{{ weekday(d.date) }} {{ fmtDay(d.date) }}</td>
          <td class="num">{{ d.reported ? fmt(d.orders) : '–' }}</td>
          <td class="num">{{ d.reported ? fmt(d.on_time) : '–' }}</td>
          <td class="num">{{ d.reported ? pct(d.otif) : '' }}</td>
          <td class="num" :class="d.delayed ? 'text-bad' : ''">{{ d.reported ? fmt(d.delayed) : '–' }}</td>
          <td class="num">{{ d.reported && d.otif != null ? pct(1 - d.otif) : '' }}</td>
          <td class="num">{{ d.reported ? fmt(d.emergency) : '–' }}</td>
          <td class="num" :class="d.date <= todayLocal() && d.reported < total ? 'text-tan-ink' : 'text-ink-3'">{{ d.reported }} of {{ total }}</td>
        </tr>
        <tr class="border-t-2 border-ink font-semibold">
          <td>Week</td>
          <td class="num">{{ fmt(week.orders) }}</td>
          <td class="num">{{ fmt(week.on_time) }}</td>
          <td class="num">{{ pct(week.otif) }}</td>
          <td class="num">{{ fmt(week.delayed) }}</td>
          <td class="num">{{ week.otif == null ? '—' : pct(1 - week.otif) }}</td>
          <td class="num">{{ fmt(week.emergency) }}</td>
          <td />
        </tr>
      </tbody>
    </table>
  </div>

  <h2 class="mb-3 text-[17px] font-semibold">This week by warehouse</h2>
  <div class="card overflow-x-auto">
    <table class="table min-w-[960px]">
      <thead>
        <tr><th>Region</th><th>Warehouse</th><th class="text-right">Orders</th><th class="text-right">On time</th><th class="text-right">Emergency</th><th class="text-right">Delayed</th><th class="text-right">OTIF</th><th class="text-right">Emergency %</th><th>Reasons</th></tr>
      </thead>
      <tbody>
        <tr v-for="w in byWarehouse" :key="w.id">
          <td class="text-ink-2">{{ w.region }}</td>
          <td>
            {{ w.name }}
            <p v-if="w.missing.length" class="text-xs text-tan-ink">Not entered: {{ w.missing.map(weekday).join(', ') }}</p>
          </td>
          <td class="num">{{ fmt(w.orders) }}</td>
          <td class="num">{{ fmt(w.on_time) }}</td>
          <td class="num">{{ fmt(w.emergency) }}</td>
          <td class="num" :class="w.delayed ? 'text-bad' : ''">{{ fmt(w.delayed) }}</td>
          <td class="num">{{ pct(w.otif) }}</td>
          <td class="num">{{ pct(w.emergency_pct) }}</td>
          <td class="max-w-[280px] text-[13px] text-ink-2">{{ w.reasons.join('; ') }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
