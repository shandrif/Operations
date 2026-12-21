<script setup lang="ts">
// A month of roasting laid out like the PRODUCTION UPDATES sheet: a row a day with the batches of each blend, the
// rejection, roasted and green kg, then the month's totals by blend and the espresso and drip totals.
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDay, fmtMonth, shiftMonth, todayLocal, weekday } from '@/format';
import { GROUPS, GROUP_LABEL, summarise } from '../../../worker/roast-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import type { RoastData } from './types';

const emit = defineEmits<{ 'open-day': [string] }>();
const month = ref(todayLocal().slice(0, 7));
const thisMonth = todayLocal().slice(0, 7);
const from = computed(() => `${month.value}-01`);
const to = computed(() => addDays(`${shiftMonth(month.value, 1)}-01`, -1));

const { data, error } = useLoad(() => api<RoastData>(`/roastery/roast?from=${from.value}&to=${to.value}`), [month]);
const sum = computed(() => (data.value && data.value.from === from.value ? summarise(data.value.blends, data.value.lines, data.value.days) : null));
const one = (v: number | null | undefined) => (v == null ? '' : fmt(v, v % 1 ? 1 : 0));
const pct = (v: number | null) => (v == null ? '—' : `${fmt(v, 1)}%`);
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <button class="btn btn-quiet btn-icon" aria-label="Previous month" @click="month = shiftMonth(month, -1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <h2 class="min-w-40 text-center text-[17px] font-semibold">{{ fmtMonth(month) }}</h2>
    <button class="btn btn-quiet btn-icon" aria-label="Next month" :disabled="month >= thisMonth" @click="month = shiftMonth(month, 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
  </div>

  <template v-if="sum">
    <div class="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Roasted" :value="sum.total.roasted_kg" unit="kg" :detail="`${one(sum.total.batches)} batches`" />
      <StatCard label="Green used" :value="sum.total.green_in_kg" unit="kg" :detail="sum.total.rejection_kg ? `Includes ${one(sum.total.rejection_kg)} kg rejection` : 'No rejection'" />
      <StatCard label="Yield" :value="sum.total.yield_pct" :decimals="1" unit="%" detail="Roasted against green used" />
      <StatCard
        label="Kg per machine hour"
        :value="sum.total.kg_per_machine_hour"
        :decimals="1"
        :detail="sum.total.kg_per_labour_hour != null ? `${fmt(sum.total.kg_per_labour_hour, 1)} kg per labour hour` : 'Set each blend\'s roaster under Blends'"
      />
    </div>

    <div class="mb-6 grid gap-4 sm:grid-cols-3">
      <div v-for="g in GROUPS" :key="g" class="card card-pad">
        <p class="text-[13px] text-ink-2">{{ GROUP_LABEL[g] }}</p>
        <p class="mt-1 text-[22px] font-medium tabular-nums">{{ one(sum.groups[g].roasted_kg) || '0' }} <span class="text-[13px] font-normal text-ink-3">kg roasted</span></p>
        <p class="text-[13px] text-ink-2 tabular-nums">{{ one(sum.groups[g].batches) || '0' }} batches · {{ one(sum.groups[g].green_kg) || '0' }} kg green · {{ pct(sum.groups[g].share_pct) }} of green</p>
      </div>
    </div>

    <section class="card relative overflow-x-auto">
      <table class="table text-[13px]">
        <thead>
          <tr>
            <th class="sticky left-0 z-[1] bg-card">Day</th>
            <th v-for="b in sum.blends" :key="b.blend_id" class="num whitespace-normal leading-tight" style="min-width: 76px">{{ b.name }}</th>
            <th class="num">Rejection kg</th>
            <th class="num">Roasted kg</th>
            <th class="num">Green kg</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in sum.days" :key="d.date" class="cursor-pointer hover:bg-raised" :title="`Open ${fmtDay(d.date)}`" @click="emit('open-day', d.date)">
            <td class="sticky left-0 z-[1] whitespace-nowrap bg-card">{{ weekday(d.date) }} {{ fmtDay(d.date) }}</td>
            <td v-for="b in sum.blends" :key="b.blend_id" class="num">{{ one(d.by_blend[b.blend_id]) }}</td>
            <td class="num">{{ one(d.rejection_kg) }}</td>
            <td class="num font-medium">{{ one(d.roasted_kg) }}</td>
            <td class="num">{{ one(d.green_in_kg) }}</td>
            <td class="max-w-48 truncate text-ink-2">{{ d.note }}</td>
          </tr>
          <tr v-if="!sum.days.length"><td :colspan="sum.blends.length + 5" class="text-ink-3">Nothing roasted this month yet</td></tr>
        </tbody>
        <tfoot v-if="sum.days.length">
          <tr class="font-medium">
            <td class="sticky left-0 z-[1] border-t border-line-strong bg-card">Batches</td>
            <td v-for="b in sum.blends" :key="b.blend_id" class="num border-t border-line-strong">{{ one(b.batches) }}</td>
            <td class="num border-t border-line-strong">{{ one(sum.total.rejection_kg) }}</td>
            <td class="num border-t border-line-strong">{{ one(sum.total.roasted_kg) }}</td>
            <td class="num border-t border-line-strong">{{ one(sum.total.green_in_kg) }}</td>
            <td class="border-t border-line-strong" />
          </tr>
          <tr>
            <td class="sticky left-0 z-[1] bg-card text-ink-2">Roasted kg</td>
            <td v-for="b in sum.blends" :key="b.blend_id" class="num">{{ one(b.roasted_kg) }}</td>
            <td colspan="4" />
          </tr>
          <tr>
            <td class="sticky left-0 z-[1] bg-card text-ink-2">Green kg</td>
            <td v-for="b in sum.blends" :key="b.blend_id" class="num">{{ one(b.green_kg) }}</td>
            <td colspan="4" />
          </tr>
          <tr>
            <td class="sticky left-0 z-[1] bg-card text-ink-2">Share of green</td>
            <td v-for="b in sum.blends" :key="b.blend_id" class="num">{{ pct(b.share_pct) }}</td>
            <td colspan="4" />
          </tr>
        </tfoot>
      </table>
    </section>
    <p class="mt-3 text-[13px] text-ink-3">Batches of each blend by day. Green kg includes the rejection. Click a day to open it.</p>
  </template>
</template>
