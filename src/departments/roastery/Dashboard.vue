<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, fmtDay, todayLocal, weekLabel } from '@/format';
import { BlurReveal } from '@/components/ui/blur-reveal';
import StatCard from '@/components/StatCard.vue';
import LineChart from '@/components/LineChart.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import { LOW_DAYS, STATUS_LABEL, daysOnHand, latestLevels, shortName, tons, type Order, type Stock, type Summary } from './types';

const today = todayLocal();
const s = useLoad(() => api<Summary>(`/roastery/summary?today=${today}`));
const st = useLoad(() => api<Stock>('/roastery/stock'));
const o = useLoad(() => api<{ orders: Order[] }>('/roastery/orders'));

const change = computed(() => {
  const d = s.data.value;
  if (!d || !d.last_month_tons) return undefined;
  const pct = ((d.month_tons - d.last_month_tons) / d.last_month_tons) * 100;
  return { text: `${pct >= 0 ? '+' : ''}${fmt(pct)}% vs the same days last month`, tone: pct >= 0 ? ('good' as const) : ('bad' as const) };
});
const thisWeek = computed(() => s.data.value?.weeks.at(-1));

const chart = computed(() => {
  const w = s.data.value?.weeks ?? [];
  return {
    labels: w.map((x) => weekLabel(x.week_start).replace('Week ', 'W')),
    main: w.map((x) => x.output_tons),
    compare: w.map((x) => x.weekly_tons ?? null),
  };
});

const productRows = computed(() => {
  const rows = (s.data.value?.products ?? []).map((p) => ({ ...p, tons: tons(p.quantity, p.kg_per_unit) }));
  const max = Math.max(1, ...rows.map((r) => r.tons));
  return rows.slice(0, 8).map((r) => ({ ...r, share: r.tons / max }));
});

// Stock groups with the fewest days on hand.
const groups = computed(() => {
  const d = st.data.value;
  if (!d) return [];
  const latest = latestLevels(d.levels);
  return d.groups
    .map((g) => {
      const qty = d.items.filter((i) => i.group_id === g.id && i.active).reduce((sum, i) => sum + (latest.get(i.id)?.now.quantity ?? 0), 0);
      return { ...g, qty, doh: daysOnHand(qty, g.monthly_target) };
    })
    .filter((g) => g.doh != null)
    .sort((a, b) => a.doh! - b.doh!);
});
const lowCount = computed(() => groups.value.filter((g) => g.doh! < LOW_DAYS).length);
const greenTons = computed(() => {
  const d = st.data.value;
  if (!d) return null;
  const latest = latestLevels(d.levels);
  const ids = new Set(d.groups.filter((g) => g.kind === 'green').map((g) => g.id));
  return d.items.filter((i) => i.active && ids.has(i.group_id)).reduce((sum, i) => sum + (latest.get(i.id)?.now.quantity ?? 0), 0) / 1000;
});
const openOrders = computed(() => (o.data.value?.orders ?? []).filter((x) => x.status === 'ordered' || x.status === 'on_the_way'));
</script>

<template>
  <ErrorBox :error="s.error.value ?? st.error.value ?? o.error.value" />
  <BlurReveal>
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Roasted this month" :value="s.data.value?.month_tons ?? null" :decimals="1" unit="t" :detail="change?.text" :tone="change?.tone" />
      <StatCard label="This week so far" :value="thisWeek?.output_tons ?? null" :decimals="1" unit="t" :detail="thisWeek ? `${weekLabel(thisWeek.week_start)}, from ${fmtDay(thisWeek.week_start)}` : undefined" />
      <StatCard label="Green beans in stock" :value="greenTons" :decimals="1" unit="t" :detail="lowCount ? `${lowCount} ${lowCount === 1 ? 'group' : 'groups'} under ${LOW_DAYS} days` : 'Every group above 7 days'" :tone="lowCount ? 'bad' : undefined" />
      <StatCard label="Orders on the way" :value="openOrders.length" :detail="openOrders[0]?.eta ? `Next arrives ${fmtDate(openOrders[0].eta)}` : undefined" />
    </div>

    <div class="mb-6 grid gap-4 xl:grid-cols-[2fr_1fr]">
      <section class="card card-pad min-w-0">
        <div class="mb-4 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">Weekly output</h2>
          <RouterLink to="/d/roastery/weekly" class="text-[13px] text-tan-ink hover:text-ink">Weekly report</RouterLink>
        </div>
        <LineChart :labels="chart.labels" :main="chart.main" :compare="chart.compare" main-label="Output from daily production" compare-label="Weekly tons, as reported" unit="t" :height="300" />
      </section>

      <section class="card card-pad min-w-0">
        <div class="mb-4 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">This month by product</h2>
          <RouterLink to="/d/roastery/production" class="text-[13px] text-tan-ink hover:text-ink">Production</RouterLink>
        </div>
        <p v-if="!productRows.length" class="text-ink-3">Nothing entered this month yet</p>
        <ul class="flex flex-col gap-3">
          <li v-for="p in productRows" :key="p.id">
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span class="truncate">{{ shortName(p.name) }}</span>
              <span class="shrink-0 tabular-nums text-ink-2">{{ p.kg_per_unit ? `${fmt(p.tons, 1)} t` : `${fmt(p.quantity)} ${p.unit}` }}</span>
            </div>
            <div class="mt-1 h-1 rounded-full bg-raised"><div class="h-1 rounded-full bg-ink/70" :style="{ width: `${Math.max(2, p.share * 100)}%` }" /></div>
          </li>
        </ul>
      </section>
    </div>

    <div class="grid gap-4 lg:grid-cols-2">
      <section class="card card-pad min-w-0">
        <div class="mb-3 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">Days on hand</h2>
          <RouterLink to="/d/roastery/stock" class="text-[13px] text-tan-ink hover:text-ink">Stock on hand</RouterLink>
        </div>
        <table class="table">
          <tbody>
            <tr v-for="g in groups.slice(0, 8)" :key="g.id">
              <td class="pl-0">{{ g.name }} <span class="text-[13px] text-ink-3">{{ g.kind === 'green' ? 'green' : 'roasted' }}</span></td>
              <td class="w-1/3">
                <div class="h-1 rounded-full bg-raised"><div class="h-1 rounded-full" :class="g.doh! < LOW_DAYS ? 'bg-bad' : 'bg-good'" :style="{ width: `${Math.min(100, (g.doh! / 60) * 100)}%` }" /></div>
              </td>
              <td class="num whitespace-nowrap pr-0" :class="g.doh! < LOW_DAYS ? 'font-medium text-bad' : ''">{{ fmt(g.doh, 1) }} days</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="card card-pad min-w-0">
        <div class="mb-3 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">Green bean orders</h2>
          <RouterLink to="/d/roastery/orders" class="text-[13px] text-tan-ink hover:text-ink">All orders</RouterLink>
        </div>
        <p v-if="!openOrders.length" class="text-ink-3">No open orders</p>
        <table v-else class="table">
          <tbody>
            <tr v-for="x in openOrders" :key="x.id">
              <td class="pl-0"><p>{{ x.description }}</p><p class="text-[13px] text-ink-3">{{ [x.group_name, x.supplier].filter(Boolean).join(' · ') }}</p></td>
              <td class="whitespace-nowrap text-ink-2">{{ fmtDate(x.eta) }}</td>
              <td class="pr-0 text-right"><span class="badge badge-tan">{{ STATUS_LABEL[x.status] }}</span></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
    <p v-if="s.data.value?.last_entry" class="mt-4 text-[13px] text-ink-3">Last production entry {{ fmtDate(s.data.value.last_entry) }}</p>
  </BlurReveal>
</template>
