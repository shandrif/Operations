<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { usePoll, useLoad } from '@/load';
import { addDays, fmt, fmtDay, todayLocal } from '@/format';
import { weekStart } from '../../../worker/roastery-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import { mugGrid, shipmentStats, sumShipments, type MugData, type Shipment, type Warehouse } from './types';

const today = todayLocal();
const sunday = weekStart(today);
const mugs = useLoad(() => api<MugData>('/warehouse/mugs'));
const ship = useLoad(() => api<{ warehouses: Warehouse[]; shipments: Shipment[] }>(`/warehouse/shipments?from=${sunday}&to=${addDays(sunday, 6)}`));
usePoll(() => {
  mugs.reload();
  ship.reload();
});

const grid = computed(() => (mugs.data.value ? mugGrid(mugs.data.value) : null));
const countedToday = computed(() => grid.value?.warehouses.filter((w) => w.last === today).length ?? 0);
const week = computed(() => {
  const t = sumShipments(ship.data.value?.shipments ?? []);
  return { ...t, ...shipmentStats(t) };
});
const todayShip = computed(() => (ship.data.value?.shipments ?? []).filter((s) => s.date === today).length);
const byWarehouse = computed(() =>
  (ship.data.value?.warehouses ?? []).map((w) => {
    const rows = (ship.data.value?.shipments ?? []).filter((s) => s.warehouse_id === w.id);
    const t = sumShipments(rows);
    return { ...w, ...t, ...shipmentStats(t), today: rows.some((r) => r.date === today) };
  }),
);
const pct = (v: number | null) => (v == null ? '—' : `${fmt(v * 100)}%`);
</script>

<template>
  <ErrorBox :error="mugs.error.value ?? ship.error.value" />
  <div class="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    <StatCard label="Mugs in all warehouses" :value="grid?.grandTotal ?? null" unit="pcs" detail="Latest count in each warehouse" />
    <StatCard
      label="Mug counts today"
      :value="countedToday"
      :unit="`of ${grid?.warehouses.length ?? 0}`"
      :detail="countedToday === grid?.warehouses.length ? 'Every warehouse has counted' : 'Warehouses still to count are marked below'"
      :tone="countedToday === grid?.warehouses.length ? 'good' : undefined"
    />
    <StatCard label="On time this week" :value="week.otif == null ? null : week.otif * 100" unit="%" :detail="`${fmt(week.on_time)} of ${fmt(week.orders)} orders, ${fmt(week.delayed)} delayed`" />
    <StatCard label="Emergency shipments this week" :value="week.emergency" :detail="`Shipments entered today: ${todayShip} of ${byWarehouse.length}`" />
  </div>

  <div class="grid gap-4 xl:grid-cols-2">
    <div v-if="grid" class="card overflow-x-auto">
      <div class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 class="font-semibold">Mugs by warehouse</h2>
        <RouterLink to="/d/warehouse/mugs" class="text-[13px] text-good hover:text-ink">All mugs</RouterLink>
      </div>
      <table class="table">
        <thead><tr><th>Warehouse</th><th class="text-right">Hot</th><th class="text-right">Cold</th><th class="text-right">Stanley</th><th class="text-right">Total</th><th class="text-right">Counted</th></tr></thead>
        <tbody>
          <tr v-for="w in grid.warehouses" :key="w.id">
            <td>{{ w.name }}</td>
            <td v-for="g in grid.groups" :key="g.key" class="num">{{ fmt(g.totals[w.id]) }}</td>
            <td class="num font-medium">{{ fmt(grid.grand[w.id]) }}</td>
            <td class="num" :class="w.last === today ? 'text-ink-3' : 'text-tan-ink'">{{ w.last ? (w.last === today ? 'Today' : fmtDay(w.last)) : 'Never' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card overflow-x-auto">
      <div class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 class="font-semibold">Shipments this week</h2>
        <RouterLink to="/d/warehouse/shipments" class="text-[13px] text-good hover:text-ink">Details</RouterLink>
      </div>
      <table class="table">
        <thead><tr><th>Warehouse</th><th class="text-right">Orders</th><th class="text-right">OTIF</th><th class="text-right">Emergency</th><th class="text-right">Today</th></tr></thead>
        <tbody>
          <tr v-for="w in byWarehouse" :key="w.id">
            <td>{{ w.name }}</td>
            <td class="num">{{ fmt(w.orders) }}</td>
            <td class="num" :class="w.delayed ? 'text-bad' : ''">{{ pct(w.otif) }}</td>
            <td class="num">{{ fmt(w.emergency) }}</td>
            <td class="num" :class="w.today ? 'text-ink-3' : 'text-tan-ink'">{{ w.today ? 'Entered' : 'Not yet' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
