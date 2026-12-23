<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { Upload as UploadIcon } from 'lucide-vue-next';
import { fmt, fmtDate, fmtDay, todayLocal } from '@/format';
import { BlurReveal } from '@/components/ui/blur-reveal';
import StatCard from '@/components/StatCard.vue';
import LineChart from '@/components/LineChart.vue';
import { AGE_BANDS, ageBands, byBuyer, changes, daysWaiting, sarTotal, toSar } from '../../../worker/procurement-calc';
import { noMeetingsFor } from '../../../worker/meetings';
import { NO_BUYER, NONE, type ProcurementData } from './types';

const props = defineProps<{ data: ProcurementData }>();
defineEmits<{ changed: [] }>();

const pr = computed(() => props.data.pr);
const po = computed(() => props.data.po);
const prRows = computed(() => pr.value?.rows ?? []);
const poRows = computed(() => po.value?.rows ?? []);
const plural = (n: number, one: string) => `${fmt(n)} ${n === 1 ? one : `${one}s`}`;

// ---------- which reports these figures come from ----------
const WEEK = 7;
const sources = computed(() =>
  [
    { name: 'Pending PRs', date: pr.value?.date },
    { name: 'Pending POs', date: po.value?.date },
  ].map((s) => ({ ...s, age: s.date ? daysWaiting(s.date, todayLocal()) : null })),
);

// ---------- cards ----------
const prDocs = computed(() => [...new Set(prRows.value.map((r) => r.requisition))]);
const since = (now: string[], before: { date: string; documents: string[] } | null | undefined) => {
  if (!before) return '';
  const c = changes(now, before.documents);
  return `${fmt(c.added)} new, ${fmt(c.cleared)} cleared since ${fmtDay(before.date)}`;
};
const prDetail = computed(() => since(prDocs.value, pr.value?.previous) || plural(prRows.value.length, 'line'));
const poDetail = computed(() => {
  const l = po.value;
  if (!l) return 'No PO report yet';
  const oldest = Math.max(0, ...l.rows.map((r) => daysWaiting(r.created, l.date)));
  return since(l.rows.map((r) => r.order_no), l.previous) || (l.rows.length ? `Oldest waiting ${plural(oldest, 'day')}` : 'Nothing waiting');
});
const noBuyer = computed(() => prRows.value.filter((r) => !r.buyer));
const value = computed(() => sarTotal(poRows.value));
const millions = computed(() => value.value.sar >= 1_000_000);
const foreign = computed(() => poRows.value.some((r) => r.currency !== 'SAR' && toSar(r) != null));

// ---------- days waiting ----------
const bands = computed(() => {
  const p = pr.value ? ageBands(pr.value.rows.map((r) => ({ id: r.requisition, created: r.created })), pr.value.date) : [];
  const o = po.value ? ageBands(po.value.rows.map((r) => ({ id: r.order_no, created: r.created })), po.value.date) : [];
  return AGE_BANDS.map((label, i) => ({ label, pr: p[i] ?? 0, po: o[i] ?? 0 }));
});
const tallest = computed(() => Math.max(1, ...bands.value.flatMap((b) => [b.pr, b.po])));

// ---------- lists ----------
const buyers = computed(() => byBuyer(prRows.value, poRows.value));
const oldestPrs = computed(() => {
  const l = pr.value;
  if (!l) return [];
  return prDocs.value
    .map((no) => {
      const lines = l.rows.filter((r) => r.requisition === no);
      return { no, requester: lines[0].requester, what: lines[0].description, more: lines.length - 1, days: daysWaiting(lines[0].created, l.date) };
    })
    .sort((a, b) => b.days - a.days)
    .slice(0, 6);
});
const largestPos = computed(() =>
  poRows.value
    .map((r) => ({ ...r, sar: toSar(r) }))
    .filter((r) => r.sar != null)
    .sort((a, b) => b.sar! - a.sar!)
    .slice(0, 6),
);

// ---------- supplier meetings ----------
const noMeetings = computed(() => noMeetingsFor(props.data.answers, props.data.meetings));

// ---------- week by week, once there are two report dates ----------
const trend = computed(() => {
  const dates = [...new Set(props.data.uploads.map((u) => u.report_date))].sort().slice(-26);
  const of = (kind: string) => dates.map((d) => props.data.uploads.find((u) => u.kind === kind && u.report_date === d)?.documents ?? null);
  return { labels: dates.map(fmtDay), pr: of('pr'), po: of('po') };
});
const buyerLink = (section: string, buyer: string) => ({ path: `/d/procurement/${section}`, query: { buyer: buyer || NONE } });
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">
      <template v-for="(s, i) in sources" :key="s.name">
        <template v-if="i"> · </template>{{ s.name }}
        <template v-if="s.date">{{ fmtDate(s.date) }}<span v-if="s.age! > WEEK" class="text-bad"> ({{ s.age }} days old)</span></template>
        <span v-else class="text-bad">not uploaded yet</span>
      </template>
    </p>
    <RouterLink to="/d/procurement/uploads" class="btn"><UploadIcon :size="16" :stroke-width="1.5" />Upload reports</RouterLink>
  </div>

  <BlurReveal>
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Pending PRs" :value="pr ? prDocs.length : null" :detail="pr ? prDetail : 'No PR report yet'" />
      <StatCard
        label="PRs with no buyer"
        :value="pr ? new Set(noBuyer.map((r) => r.requisition)).size : null"
        :detail="noBuyer.length ? `${plural(noBuyer.length, 'line')} to assign` : pr ? 'Every line has a buyer' : undefined"
        :tone="noBuyer.length ? 'bad' : undefined"
      />
      <StatCard label="Pending POs" :value="po ? poRows.length : null" :detail="poDetail" />
      <StatCard
        label="Value of pending POs"
        :value="po ? (millions ? value.sar / 1_000_000 : value.sar) : null"
        :decimals="millions ? 2 : 0"
        :unit="millions ? 'M SAR' : 'SAR'"
        :detail="value.other.length ? `Plus ${value.other.map((o) => `${fmt(o.amount)} ${o.currency}`).join(', ')}` : foreign ? 'USD at 3.75, AED at 1.02' : undefined"
      />
    </div>

    <div class="mb-6 grid gap-4 xl:grid-cols-[3fr_2fr]">
      <section class="card card-pad flex min-w-0 flex-col">
        <div class="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 class="text-[17px] font-semibold">Days waiting</h2>
          <div class="flex gap-4 text-[13px] text-ink-2">
            <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-good" />PRs</span>
            <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-tan" />POs</span>
          </div>
        </div>
        <ul class="grid min-h-[240px] flex-1 grid-cols-5">
          <li v-for="b in bands" :key="b.label" class="flex flex-col">
            <div class="flex flex-1 items-end justify-center gap-0.5 border-b border-line-strong">
              <div v-for="s in [{ n: b.pr, name: 'PRs', c: 'bg-good' }, { n: b.po, name: 'POs', c: 'bg-tan' }]" :key="s.name" class="flex h-full w-6 flex-col items-center justify-end" :title="`${s.n} ${s.name}, ${b.label} days`">
                <span class="mb-1 text-[13px] tabular-nums" :class="s.n ? 'text-ink' : 'text-ink-3'">{{ s.n }}<span class="sr-only"> {{ s.name }}</span></span>
                <!-- 26px is the number above the column -->
                <div class="w-full rounded-t" :class="s.c" :style="{ height: `calc((100% - 26px) * ${s.n / tallest})` }" />
              </div>
            </div>
            <p class="pt-2 text-center text-[13px] whitespace-nowrap text-ink-2">{{ b.label }}</p>
          </li>
        </ul>
        <p class="mt-3 text-[13px] text-ink-3">Days from creation to the date of the report</p>
      </section>

      <section class="card min-w-0">
        <h2 class="px-5 pt-5 pb-2 text-[17px] font-semibold">By buyer</h2>
        <div class="relative overflow-x-auto px-2 pb-2">
          <table class="table">
            <thead><tr><th>Buyer</th><th class="num">PRs</th><th class="num">PR lines</th><th class="num">POs</th><th class="num">PO value, SAR</th></tr></thead>
            <tbody>
              <tr v-for="b in buyers" :key="b.buyer">
                <td class="whitespace-nowrap" :class="b.buyer ? '' : 'text-bad'">{{ b.buyer || NO_BUYER }}</td>
                <td class="num"><RouterLink v-if="b.prs" :to="buyerLink('prs', b.buyer)" class="text-good underline-offset-2 hover:underline">{{ fmt(b.prs) }}</RouterLink><span v-else class="text-ink-3">0</span></td>
                <td class="num">{{ fmt(b.lines) }}</td>
                <td class="num"><RouterLink v-if="b.pos" :to="buyerLink('pos', b.buyer)" class="text-good underline-offset-2 hover:underline">{{ fmt(b.pos) }}</RouterLink><span v-else class="text-ink-3">0</span></td>
                <td class="num">{{ b.pos ? fmt(b.sar) : '—' }}</td>
              </tr>
              <tr v-if="!buyers.length"><td colspan="5" class="text-ink-3">Nothing pending</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <section v-if="trend.labels.length > 1" class="card card-pad mb-6">
      <h2 class="mb-4 text-[17px] font-semibold">Pending at each report</h2>
      <LineChart :labels="trend.labels" :main="trend.pr" :compare="trend.po" main-label="PRs" compare-label="POs" :decimals="0" :height="220" fluid />
    </section>

    <div class="grid gap-4 lg:grid-cols-2">
      <section class="card card-pad min-w-0">
        <div class="mb-3 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">Longest waiting PRs</h2>
          <RouterLink to="/d/procurement/prs" class="text-[13px] text-good hover:text-ink">All PRs</RouterLink>
        </div>
        <p v-if="!oldestPrs.length" class="text-ink-3">Nothing pending</p>
        <ul class="divide-y divide-line">
          <li v-for="r in oldestPrs" :key="r.no" class="flex items-center justify-between gap-4 py-2.5 text-sm">
            <div class="min-w-0">
              <p class="truncate">{{ r.what }}<span v-if="r.more" class="text-ink-3"> and {{ plural(r.more, 'more line') }}</span></p>
              <p class="text-[13px] text-ink-3">{{ r.no }} · {{ r.requester }}</p>
            </div>
            <span class="shrink-0 tabular-nums">{{ plural(r.days, 'day') }}</span>
          </li>
        </ul>
      </section>

      <section class="card card-pad min-w-0">
        <div class="mb-3 flex items-baseline justify-between gap-4">
          <h2 class="text-[17px] font-semibold">Largest pending POs</h2>
          <RouterLink to="/d/procurement/pos" class="text-[13px] text-good hover:text-ink">All POs</RouterLink>
        </div>
        <p v-if="!largestPos.length" class="text-ink-3">Nothing pending</p>
        <ul class="divide-y divide-line">
          <li v-for="r in largestPos" :key="r.order_no" class="flex items-center justify-between gap-4 py-2.5 text-sm">
            <div class="min-w-0">
              <p class="truncate">{{ r.supplier }}</p>
              <p class="text-[13px] text-ink-3">{{ r.order_no }} · {{ plural(daysWaiting(r.created, po!.date), 'day') }}</p>
            </div>
            <span class="shrink-0 tabular-nums">{{ fmt(r.sar) }} SAR</span>
          </li>
        </ul>
      </section>
    </div>

    <section class="card card-pad mt-6">
      <div class="mb-3 flex items-baseline justify-between gap-4">
        <h2 class="text-[17px] font-semibold">Supplier meetings</h2>
        <RouterLink to="/d/procurement/meetings" class="text-[13px] text-good hover:text-ink">All meetings</RouterLink>
      </div>
      <p v-if="noMeetings" class="text-ink-2" :class="data.meetings.length ? 'mb-2' : ''">No meetings this week (reports of {{ fmtDate(noMeetings) }})</p>
      <p v-else-if="!data.meetings.length" class="text-ink-3">None recorded yet</p>
      <ul class="divide-y divide-line">
        <li v-for="m in data.meetings.slice(0, 3)" :key="m.id" class="grid gap-x-6 py-2.5 text-sm md:grid-cols-[240px_minmax(0,1fr)]">
          <div><p>{{ m.supplier }}</p><p class="text-[13px] text-ink-3">{{ fmtDate(m.date) }}</p></div>
          <p class="line-clamp-2 text-ink-2">{{ m.notes_text }}</p>
        </li>
      </ul>
    </section>
  </BlurReveal>
</template>
