<script setup lang="ts">
// Roasting KPIs for a week, a month or any range: per machine, per day and per bean.
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDay, fmtMonth, shiftMonth, todayLocal, weekday, weekLabel } from '@/format';
import { weekStart } from '../../../worker/roastery-calc';
import { summarise } from '../../../worker/batches-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import type { BatchData } from './types';

const emit = defineEmits<{ 'open-day': [string] }>();

type Mode = 'week' | 'month' | 'range';
const mode = ref<Mode>('week');
const today = todayLocal();
const anchor = ref(today);
const range = ref({ from: addDays(today, -29), to: today });

const period = computed(() => {
  if (mode.value === 'week') {
    const from = weekStart(anchor.value);
    return { from, to: addDays(from, 6), label: weekLabel(from, true) };
  }
  if (mode.value === 'month') {
    const m = anchor.value.slice(0, 7);
    return { from: `${m}-01`, to: addDays(`${shiftMonth(m, 1)}-01`, -1), label: fmtMonth(m) };
  }
  const { from, to } = range.value;
  return { from, to, label: `${fmtDay(from)} to ${fmtDay(to)}` };
});
function shift(by: number) {
  anchor.value = mode.value === 'week' ? addDays(anchor.value, 7 * by) : `${shiftMonth(anchor.value.slice(0, 7), by)}-01`;
}

const { data, error } = useLoad(
  () => (period.value.from && period.value.to && period.value.from <= period.value.to ? api<BatchData>(`/roastery/batches?from=${period.value.from}&to=${period.value.to}`) : Promise.resolve(null)),
  [() => period.value.from, () => period.value.to],
);
const sum = computed(() => (data.value ? summarise(data.value.machines, data.value.machine_days, data.value.batches) : null));
// Machines that are active or did something in the period.
const machineRows = computed(() => {
  const active = new Set((data.value?.machines ?? []).filter((m) => m.active).map((m) => m.id));
  return (sum.value?.machines ?? []).filter((m) => active.has(m.machine_id) || m.batches || m.running_hours || m.planned_hours || m.downtime_hours);
});
const pct = (v: number | null) => (v == null ? '—' : `${fmt(v, 0)}%`);
const one = (v: number | null) => fmt(v, 1);
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <div class="flex rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="Period">
      <button v-for="m in (['week', 'month', 'range'] as Mode[])" :key="m" class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="mode === m ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="mode = m">
        {{ m === 'range' ? 'Dates' : m === 'week' ? 'Week' : 'Month' }}
      </button>
    </div>
    <template v-if="mode !== 'range'">
      <button class="btn btn-quiet btn-icon" :aria-label="`Previous ${mode}`" @click="shift(-1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="min-w-40 text-center text-[17px] font-semibold">{{ period.label }}</h2>
      <button class="btn btn-quiet btn-icon" :aria-label="`Next ${mode}`" @click="shift(1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </template>
    <template v-else>
      <input v-model="range.from" class="input h-9 w-40" type="date" aria-label="From" />
      <span class="text-ink-3">to</span>
      <input v-model="range.to" class="input h-9 w-40" type="date" aria-label="To" />
    </template>
  </div>

  <template v-if="sum">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
      <StatCard label="Roasted" :value="sum.total.roasted_kg" :decimals="0" unit="kg" :detail="`${fmt(sum.total.batches)} batches, ${fmt(sum.total.green_kg, 0)} kg green in`" />
      <StatCard label="Kg per machine hour" :value="sum.total.kg_per_machine_hour" :decimals="1" :detail="`${fmt(sum.total.batch_hours, 1)} hours of roasting`" />
      <StatCard label="Kg per labour hour" :value="sum.total.kg_per_labour_hour" :decimals="1" :detail="`${fmt(sum.total.labour_hours, 1)} labour hours (roasting time × staff)`" />
      <StatCard label="Capacity used" :value="sum.total.utilisation_pct" :decimals="0" unit="%" :detail="`${fmt(sum.total.planned_hours, 1)} planned hours`" />
      <StatCard label="Roast loss" :value="sum.total.loss_pct" :decimals="1" unit="%" detail="Green weight lost in roasting" />
      <StatCard label="Rejected batches" :value="sum.total.rejected" :detail="sum.total.batches ? `${fmt((sum.total.rejected / sum.total.batches) * 100, 1)}% of batches` : 'No batches'" />
    </div>

    <section class="card mb-6 overflow-x-auto">
      <h3 class="px-5 pt-4 pb-2 text-[15px] font-semibold">By machine</h3>
      <table class="table text-[13px]">
        <thead>
          <tr>
            <th>Machine</th><th class="num">Batches</th><th class="num">Rejected</th><th class="num">Green kg</th><th class="num">Roasted kg</th><th class="num">Loss</th>
            <th class="num">Running h</th><th class="num">Downtime h</th><th class="num">Kg / machine h</th><th class="num">Kg / labour h</th><th class="num">Capacity used</th><th class="num">Batch fill</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in machineRows" :key="m.machine_id">
            <td>{{ m.name }}</td><td class="num">{{ fmt(m.batches) }}</td><td class="num">{{ fmt(m.rejected) }}</td><td class="num">{{ fmt(m.green_kg, 1) }}</td>
            <td class="num font-medium">{{ fmt(m.roasted_kg, 1) }}</td><td class="num">{{ m.loss_pct == null ? '—' : `${fmt(m.loss_pct, 1)}%` }}</td>
            <td class="num">{{ one(m.running_hours) }}</td><td class="num">{{ one(m.downtime_hours) }}</td><td class="num">{{ one(m.kg_per_machine_hour) }}</td><td class="num">{{ one(m.kg_per_labour_hour) }}</td>
            <td class="num">{{ pct(m.utilisation_pct) }}</td><td class="num">{{ pct(m.fill_pct) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="font-medium">
            <td class="border-t border-line-strong">Total</td><td class="num border-t border-line-strong">{{ fmt(sum.total.batches) }}</td><td class="num border-t border-line-strong">{{ fmt(sum.total.rejected) }}</td>
            <td class="num border-t border-line-strong">{{ fmt(sum.total.green_kg, 1) }}</td><td class="num border-t border-line-strong">{{ fmt(sum.total.roasted_kg, 1) }}</td>
            <td class="num border-t border-line-strong">{{ sum.total.loss_pct == null ? '—' : `${fmt(sum.total.loss_pct, 1)}%` }}</td><td class="num border-t border-line-strong">{{ one(sum.total.running_hours) }}</td>
            <td class="num border-t border-line-strong">{{ one(sum.total.downtime_hours) }}</td><td class="num border-t border-line-strong">{{ one(sum.total.kg_per_machine_hour) }}</td><td class="num border-t border-line-strong">{{ one(sum.total.kg_per_labour_hour) }}</td>
            <td class="num border-t border-line-strong">{{ pct(sum.total.utilisation_pct) }}</td><td class="num border-t border-line-strong">{{ pct(sum.total.fill_pct) }}</td>
          </tr>
        </tfoot>
      </table>
    </section>

    <div class="grid gap-6 xl:grid-cols-[3fr_2fr]">
      <section class="card overflow-x-auto">
        <h3 class="px-5 pt-4 pb-2 text-[15px] font-semibold">By day</h3>
        <table class="table text-[13px]">
          <thead>
            <tr>
              <th>Day</th>
              <th v-for="m in machineRows" :key="m.machine_id" class="num">{{ m.name }}</th>
              <th class="num">Total kg</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in sum.days" :key="d.date" class="cursor-pointer hover:bg-raised" :title="`Open ${fmtDay(d.date)}`" @click="emit('open-day', d.date)">
              <td class="whitespace-nowrap">{{ weekday(d.date) }} {{ fmtDay(d.date) }}</td>
              <td v-for="m in machineRows" :key="m.machine_id" class="num">
                <template v-if="d.by_machine[m.machine_id]">{{ fmt(d.by_machine[m.machine_id].roasted_kg, 1) }} <span class="text-ink-3">· {{ d.by_machine[m.machine_id].batches }}</span></template>
              </td>
              <td class="num font-medium">{{ fmt(d.roasted_kg, 1) }}</td>
            </tr>
            <tr v-if="!sum.days.length"><td :colspan="machineRows.length + 2" class="text-ink-3">No batches in this period</td></tr>
          </tbody>
        </table>
        <p class="px-5 pb-4 text-[13px] text-ink-3">Roasted kg, then the number of batches. Click a day to open it.</p>
      </section>

      <section class="card overflow-x-auto">
        <h3 class="px-5 pt-4 pb-2 text-[15px] font-semibold">By bean</h3>
        <table class="table text-[13px]">
          <thead><tr><th>Bean</th><th class="num">Batches</th><th class="num">Roasted kg</th></tr></thead>
          <tbody>
            <tr v-for="b in sum.beans" :key="b.bean">
              <td>{{ b.bean }}</td>
              <td class="num">{{ fmt(b.batches) }}<span v-if="b.rejected" class="text-ink-3"> · {{ b.rejected }} rejected</span></td>
              <td class="num font-medium">{{ fmt(b.roasted_kg, 1) }}</td>
            </tr>
            <tr v-if="!sum.beans.length"><td colspan="3" class="text-ink-3">No batches in this period</td></tr>
          </tbody>
        </table>
      </section>
    </div>

    <p class="mt-4 text-[13px] text-ink-3">
      Kg per machine hour is roasted kg over roasting time (each batch's minutes). Kg per labour hour is roasted kg over roasting time times staff.
      Each counts only batches with a roasted weight and those inputs. Capacity used is batches against what the planned hours allow at the machine's minutes a batch.
      Batch fill is green kg against the machine's batch capacity. A figure shows a dash until its inputs are entered.
    </p>
  </template>
</template>
