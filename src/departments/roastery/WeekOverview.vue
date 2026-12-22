<script setup lang="ts">
// The weekly report as leadership reads it: the verdict, four figures, the 12-week trend, what needs attention,
// the days, the mix and stock cover. Built by the API (worker/week-overview.ts), the same as the Sunday email.
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDay, todayLocal, weekday, weekLabel } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import type { Overview } from '../../../worker/week-overview';
import { LOW_DAYS } from './types';

const props = defineProps<{ week: string; latest: string }>();
const emit = defineEmits<{ (e: 'week', w: string): void }>();

const { data, error } = useLoad(() => api<{ overview: Overview }>(`/roastery/weeks/${props.week}/overview?today=${todayLocal()}`), [() => props.week]);
const o = computed(() => data.value?.overview ?? null);
const vs = (pct: number | null, what: string) => (pct == null ? '' : `${pct >= 0 ? '+' : '−'}${fmt(Math.abs(pct), 0)}% vs ${what}`);
const outputChange = computed(() => (o.value?.output.prev ? ((o.value.output.tons - o.value.output.prev) / o.value.output.prev) * 100 : null));

// ---- the 12-week chart: bars of green roasted, the plan as a tick on each, this week in the accent
const W = 720;
const H = 260;
const pad = { t: 12, r: 8, b: 28, l: 36 };
const chart = computed(() => {
  const t = o.value?.trend ?? [];
  const max = Math.max(10, ...t.flatMap((x) => [x.green ?? 0, x.plan ?? 0]));
  const top = Math.ceil(max / 10) * 10;
  const step = (W - pad.l - pad.r) / Math.max(1, t.length);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  return {
    ticks: [0, 0.5, 1].map((f) => ({ v: Math.round(top * f), y: y(top * f) })),
    bars: t.map((x, i) => ({ ...x, x: pad.l + i * step + step * 0.2, w: step * 0.6, y: x.green == null ? null : y(x.green), py: x.plan == null ? null : y(x.plan), label: weekLabel(x.week).replace('Week ', 'W') })),
    base: y(0),
  };
});
const hover = ref<number | null>(null);

const dayMax = computed(() => Math.max(1, ...(o.value?.days ?? []).map((d) => d.green)));
const stockMax = computed(() => Math.max(30, ...(o.value?.stock ?? []).map((s) => s.doh ?? 0)));
const stockShown = computed(() => (o.value?.stock ?? []).filter((s) => s.doh != null).slice(0, 6));
const productMax = computed(() => Math.max(1, ...(o.value?.products ?? []).map((p) => p.tons)));
const DOT = { bad: 'bg-bad', neutral: 'bg-ink-3', good: 'bg-good' } as const;
</script>

<template>
  <ErrorBox :error="error" />
  <section v-if="o" class="mb-10">
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <div>
        <h2 class="text-[22px] font-medium">{{ weekLabel(o.week, true) }}<span v-if="o.inProgress" class="ml-2 text-base text-ink-3">so far</span></h2>
        <p class="text-[13px] text-ink-3">{{ fmtDay(o.week) }} – {{ fmtDay(o.end) }}</p>
      </div>
      <div class="ml-auto flex gap-1">
        <button class="btn btn-quiet btn-sm" aria-label="Previous week" @click="emit('week', addDays(o.week, -7))"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
        <button class="btn btn-quiet btn-sm" aria-label="Next week" :disabled="o.week >= latest" @click="emit('week', addDays(o.week, 7))"><ChevronRight :size="16" :stroke-width="1.5" /></button>
      </div>
    </div>

    <p class="mb-6 max-w-3xl text-[19px] leading-snug">{{ o.verdict }}</p>

    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Green coffee roasted" :value="o.green.tons" :decimals="1" unit="t"
        :detail="o.attainment != null ? `${fmt(o.attainment, 0)}% of the ${fmt(o.plan, 1)} t plan` : o.plan == null ? 'No plan entered' : ''"
        :tone="o.attainment == null ? undefined : o.attainment >= 95 ? 'good' : 'bad'" />
      <StatCard label="Roasted out" :value="o.roasted" :decimals="1" unit="t" :detail="o.loss == null ? '' : `${fmt(o.loss, 1)}% roast loss`" />
      <StatCard label="Batches" :value="o.batches" :detail="o.rejectedKg > 0 ? `${fmt(o.rejectedKg)} kg rejected` : 'None rejected'" :tone="o.rejectedKg > 0 ? 'bad' : undefined" />
      <StatCard label="Packed output" :value="o.output.tons" :decimals="1" unit="t" :detail="vs(outputChange, 'last week')" />
    </div>

    <div class="mt-4 grid gap-4 lg:grid-cols-3">
      <div class="card card-pad lg:col-span-2">
        <div class="mb-3 flex flex-wrap items-center gap-4 text-[13px] text-ink-2">
          <h3 class="mr-auto text-[15px] font-medium text-ink">Green coffee roasted, last 12 weeks</h3>
          <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-good" />This week</span>
          <span class="flex items-center gap-2"><span class="h-0.5 w-3 bg-tan-ink" />Plan</span>
          <span v-if="o.avg8 != null" class="text-ink-3">8-week average {{ fmt(o.avg8, 1) }} t</span>
        </div>
        <svg :viewBox="`0 0 ${W} ${H}`" class="w-full" role="img" aria-label="Green coffee roasted per week against plan" @mouseleave="hover = null">
          <g v-for="t in chart.ticks" :key="t.v">
            <line :x1="pad.l" :x2="W - pad.r" :y1="t.y" :y2="t.y" stroke="currentColor" class="text-line" />
            <text :x="pad.l - 8" :y="t.y + 4" text-anchor="end" class="fill-ink-3 font-mono text-[11px]">{{ t.v }}</text>
          </g>
          <g v-for="(b, i) in chart.bars" :key="b.week" @mouseenter="hover = i">
            <rect :x="b.x - 6" :y="pad.t" :width="b.w + 12" :height="chart.base - pad.t" fill="transparent" />
            <rect v-if="b.y != null" :x="b.x" :y="b.y" :width="b.w" :height="chart.base - b.y" rx="3"
              :class="b.week === o.week ? 'fill-good' : hover === i ? 'fill-ink-3/50' : 'fill-ink-3/25'" />
            <line v-if="b.py != null" :x1="b.x - 3" :x2="b.x + b.w + 3" :y1="b.py" :y2="b.py" stroke-width="2" class="stroke-tan-ink" />
            <text :x="b.x + b.w / 2" :y="H - 8" text-anchor="middle" class="font-mono text-[11px]" :class="b.week === o.week ? 'fill-ink' : 'fill-ink-3'">{{ b.label }}</text>
          </g>
        </svg>
        <p class="h-5 font-mono text-xs text-ink-2">
          <template v-if="hover != null">
            {{ weekLabel(chart.bars[hover].week) }} · {{ chart.bars[hover].green == null ? 'not recorded' : `${fmt(chart.bars[hover].green, 1)} t` }}<template v-if="chart.bars[hover].plan != null"> · plan {{ fmt(chart.bars[hover].plan, 1) }} t</template>
          </template>
        </p>
      </div>

      <div class="card card-pad">
        <h3 class="mb-3 text-[15px] font-medium">What to know</h3>
        <p v-if="!o.insights.length" class="text-ink-3">Nothing to flag this week</p>
        <ul class="space-y-3">
          <li v-for="i in o.insights" :key="i.text" class="flex gap-3 text-[14px] leading-snug">
            <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full" :class="DOT[i.tone]" />{{ i.text }}
          </li>
        </ul>
      </div>
    </div>

    <div class="card card-pad mt-4">
      <h3 class="mb-3 text-[15px] font-medium">Day by day <span class="font-normal text-ink-3">· green coffee roasted, from the batch sheet</span></h3>
      <div class="grid grid-cols-7 gap-2">
        <div v-for="d in o.days" :key="d.date" class="flex flex-col">
          <div class="flex h-24 items-end rounded-lg bg-raised/60 p-1">
            <div v-if="d.green > 0" class="w-full rounded-md bg-teal" :style="{ height: `${(d.green / dayMax) * 100}%` }" />
          </div>
          <p class="mt-2 text-[13px] text-ink-2">{{ weekday(d.date) }} {{ Number(d.date.slice(8)) }}</p>
          <p class="font-mono text-[13px] tabular-nums" :class="d.off ? 'text-ink-3' : ''">{{ d.off ? 'Day off' : d.green > 0 ? `${fmt(d.green / 1000, 1)} t` : '—' }}</p>
        </div>
      </div>
    </div>

    <div class="mt-4 grid gap-4 lg:grid-cols-3">
      <div class="card card-pad">
        <h3 class="mb-3 text-[15px] font-medium">Blend mix <span class="font-normal text-ink-3">· batches</span></h3>
        <p v-if="!o.blends.length" class="text-ink-3">No batches recorded</p>
        <div v-for="b in o.blends.slice(0, 8)" :key="b.label" class="mb-2.5">
          <div class="flex justify-between text-[13px]"><span>{{ b.label }}</span><span class="font-mono tabular-nums text-ink-2">{{ fmt(b.batches) }} · {{ fmt(b.share * 100, 0) }}%</span></div>
          <div class="mt-1 h-1.5 rounded-full bg-raised"><div class="h-1.5 rounded-full bg-good" :style="{ width: `${Math.max(2, b.share * 100)}%` }" /></div>
        </div>
      </div>

      <div class="card card-pad">
        <h3 class="mb-3 text-[15px] font-medium">Packed by product <span class="font-normal text-ink-3">· tons, vs last week</span></h3>
        <p v-if="!o.products.length" class="text-ink-3">No production recorded</p>
        <div v-for="p in o.products.slice(0, 8)" :key="p.name" class="mb-2.5">
          <div class="flex justify-between gap-3 text-[13px]">
            <span class="truncate">{{ p.name }}</span>
            <span class="shrink-0 font-mono tabular-nums text-ink-2">{{ fmt(p.tons, 1) }}
              <span v-if="p.prev" :class="p.tons >= p.prev ? 'text-good' : 'text-bad'">{{ p.tons >= p.prev ? '+' : '−' }}{{ fmt(Math.abs(((p.tons - p.prev) / p.prev) * 100), 0) }}%</span>
            </span>
          </div>
          <div class="mt-1 h-1.5 rounded-full bg-raised"><div class="h-1.5 rounded-full bg-ink-3/60" :style="{ width: `${Math.max(2, (p.tons / productMax) * 100)}%` }" /></div>
        </div>
      </div>

      <div class="card card-pad">
        <h3 class="mb-3 text-[15px] font-medium">Days on hand <span class="font-normal text-ink-3">· at week end, lowest first</span></h3>
        <p v-if="!stockShown.length" class="text-ink-3">No stock count by the end of this week</p>
        <div v-for="s in stockShown" :key="s.name + s.kind" class="mb-2.5">
          <div class="flex justify-between gap-3 text-[13px]">
            <span class="truncate">{{ s.name }} <span class="text-ink-3">{{ s.kind }}</span></span>
            <span class="shrink-0 font-mono tabular-nums" :class="s.doh! < LOW_DAYS ? 'text-bad' : 'text-ink-2'">{{ fmt(s.doh, 1) }} d</span>
          </div>
          <div class="mt-1 h-1.5 rounded-full bg-raised"><div class="h-1.5 rounded-full" :class="s.doh! < LOW_DAYS ? 'bg-bad' : 'bg-tan'" :style="{ width: `${Math.max(2, Math.min(100, (s.doh! / stockMax) * 100))}%` }" /></div>
        </div>
      </div>
    </div>

    <div v-if="o.b2b" class="card card-pad mt-4">
      <div class="mb-2 flex flex-wrap items-baseline gap-x-4 text-[13px]">
        <h3 class="mr-auto text-[15px] font-medium">B2B this month</h3>
        <span class="text-ink-2">{{ fmt(o.b2b.pct, 0) }}% delivered</span>
        <span class="text-ink-3">{{ fmt(o.b2b.elapsed * 100, 0) }}% of the month gone</span>
      </div>
      <div class="relative h-2 rounded-full bg-raised">
        <div class="h-2 rounded-full" :class="o.b2b.pct < o.b2b.elapsed * 100 - 5 ? 'bg-bad' : 'bg-good'" :style="{ width: `${Math.min(100, o.b2b.pct)}%` }" />
        <div class="absolute -top-1 h-4 w-0.5 bg-ink" :style="{ left: `${o.b2b.elapsed * 100}%` }" title="Today" />
      </div>
    </div>
  </section>
</template>
