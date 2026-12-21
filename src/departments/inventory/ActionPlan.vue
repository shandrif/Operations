<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { fmt, fmtDate } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';

// The artifact's "Action plan" tab (renderAct, buildTasks, dataSources), with its stock health trend (KPI history in
// the `kpi` collection, E.KH) and its control and data quality panels (controlHTML).
const { engine, version } = useEngine();
const router = useRouter();

const per = ref<'today' | 'week' | 'month'>('week');
const own = ref('');
const pri = ref('');
const src = ref('');
const lim = ref(150);
const PERS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month']] as const;
const PRI_LABEL: Record<string, string> = { P1: 'High', P2: 'Medium', P3: 'Low' };
const CATS = ['RM', 'FG', 'PK', 'CN', 'oth'];
const CAT_COLOR: Record<string, string> = { RM: '#2B8A74', FG: '#D4B38B', PK: '#84C6B2', CN: '#B6956D', oth: '#B9AFA3' };

// Artifact go(): its screen keys to the app's sections.
const SECTION: Record<string, string> = { pr: 'pr', plan: 'plans', appr: 'decisions', set: 'settings', stock: 'stock' };
function go(g: string) {
  if (g.startsWith('stock:')) {
    const E = engine.value!;
    E.PD.card = g.split(':')[1];
    E.PD.seg = null;
    E.PD.sort = null;
    g = 'stock';
  }
  router.push(`/d/inventory/${SECTION[g] ?? g}`);
}

const view = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const S: string = E.SNAPD();
  const win = { today: 0, week: 7, month: 30 }[per.value];
  const all: any[] = E.buildTasks();
  const limD = E.addD(S, win);
  let T0 = all.filter((t) => t.due <= limD);
  if (own.value) T0 = T0.filter((t) => t.own === own.value);
  const SRCS = [...new Set(T0.map((t) => t.src as string))];
  const T = T0.filter((t) => (!pri.value || t.pri === pri.value) && (!src.value || t.src === src.value));
  const appr = E.wfView().filter((r: any) => !['done', 'rej', 'ok'].includes(r.st)).length;
  const itemsUnder = new Set(T.filter((t) => t.i).map((t) => t.i));
  let val = 0;
  let hasV = false;
  itemsUnder.forEach((i) => {
    const c = E.costOf(i);
    if (c && E.IT[i]) {
      val += (+E.IT[i].st || 0) * c;
      hasV = true;
    }
  });
  const DS: any[] = E.dataSources();

  // Planned deliveries by week and category: PO line count, or value when the cost file exists.
  const bins: Record<string, number[]> = {};
  CATS.forEach((c) => (bins[c] = Array(8).fill(0)));
  let late = 0;
  const scope: any[] = E.scopeItems();
  scope.forEach((a) =>
    a.arr
      .filter((e: any) => e.k === 'po' && e.q > 0)
      .forEach((e: any) => {
        const d = e.c || e.d > 0 ? e.d : 0;
        if (!e.c && e.exp && E.lateD(e.exp) > 0) late++;
        const w = Math.min(7, Math.floor(d / 7));
        const c = CATS.slice(0, 4).includes(a.cat) ? a.cat : 'oth';
        const c2 = E.costOf(a.i);
        bins[c][w] += c2 ? e.q * c2 : 1;
      }),
  );
  const totals = Array.from({ length: 8 }, (_, w) => CATS.reduce((s, c) => s + bins[c][w], 0));

  const port = [
    ['Transfer', Object.keys(E.RI).length, 'stock:r'],
    ['Reschedule', scope.filter((a) => a.ov && a.poQ > 0 && E.recFix(a)).length, 'plan'],
    ['Reduce', scope.filter((a) => a.ov && a.poQ > 0).filter((a) => { const R = E.recPlan(a); return R && (R.r ? R.left : R.pend) > 0; }).length, 'stock:ov'],
    ['Buy', E.autoPR().length, 'pr'],
  ] as [string, number, string][];

  const sup: Record<string, any> = {};
  scope.forEach((a) =>
    (a.inc ? a.inc.po : []).forEach((x: any) => {
      const s = x[2] || 'Unknown';
      const o = (sup[s] = sup[s] || { s, lines: 0, late: 0, oldest: '', so: new Set(), ov: new Set() });
      o.lines++;
      const ld = E.poLineDate(a.i, x[4], x);
      if (ld.late) o.late++;
      if (ld.d && (!o.oldest || ld.d < o.oldest)) o.oldest = ld.d;
      if (a.so) o.so.add(a.i);
      if (a.ov) o.ov.add(a.i);
    }),
  );
  const SUP = Object.values(sup).sort((x: any, y: any) => y.late - x.late || y.lines - x.lines).slice(0, 10);

  return {
    S, T, T0, SRCS, appr, itemsUnder: itemsUnder.size, val, hasV, DS,
    stale: DS.filter((x) => x.stale).length, avail: DS.filter((x) => !x.na).length,
    bins, totals, maxBin: Math.max(1, ...totals), late, port, SUP, byValue: !!E.store.cost, whf: E.WHF as string,
  };
});

// Control and data quality (controlHTML): whole network, not the warehouse scope, as in the artifact.
const control = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const its: any[] = E.ITEMS;
  const n = its.length || 1;
  const dup = its.filter((a) => {
    const m: Record<string, number> = {};
    (a.inc ? a.inc.po : []).forEach((x: any) => (m[x[4]] = (m[x[4]] || 0) + 1));
    return Object.values(m).some((v) => v >= 2);
  }).length;
  const late30 = its.filter((a) => (a.inc ? a.inc.po : []).some((x: any) => x[3] && E.lateD(x[3]) > 30)).length;
  const dq = its.filter((a) => a.dq).length;
  const staleTr = its.filter((a) => (a.inc ? a.inc.tr : []).some((x: any) => !E.trOk(x))).length;
  const fsn = its.map((a) => {
    const w = (a.wk && a.wk[0] ? a.wk[0] : []).filter((v: number) => v > 0).length;
    return w >= 12 ? 'F' : w >= 6 ? 'S' : 'N';
  });
  const food = its.filter((a) => !E.noExp(a)).length;
  return {
    n,
    value: [
      ['Several POs for the same item and warehouse', dup],
      ['POs more than 30 days late', late30],
      ['POs flagged “check data”', dq],
      ['In-transit transfers older than 30 days', staleTr],
    ] as [string, number][],
    fsn: [
      ['F', 'Fast: issued in 12+ weeks', fsn.filter((x) => x === 'F').length, '#2B8A74'],
      ['S', 'Slow: 6–11 weeks', fsn.filter((x) => x === 'S').length, '#D4B38B'],
      ['N', 'Non-moving: under 6', fsn.filter((x) => x === 'N').length, '#B9AFA3'],
    ] as [string, string, number, string][],
    hasCost: !!E.store.cost,
    complete: [
      ['Supplier known (last PO)', its.filter((a) => E.supOf(a.i)).length, n],
      ['Unit cost', its.filter((a) => E.costOf(a.i)).length, n],
      ['Expiry — of food items (report / manual / shelf life)', its.filter((a) => E.lotsOf(a).length).length, food || n],
      ['Units per pallet', 0, n],
    ] as [string, number, number][],
  };
});

// Stock health trend: one row per uploaded day (E.KH, saved by the engine's saveKpi).
const trend = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const KH = E.KH as Record<string, any>;
  return Object.keys(KH).sort().reverse().map((d) => KH[d]);
});

const catName = (c: string) => (c === 'oth' ? 'Other' : engine.value?.catN(c) ?? c);
const ownName = (k: string) => (engine.value?.OWN[k] ? en(engine.value.OWN[k]) : '');
const stTone = (s: string) => (/New/.test(s) ? '' : /Approved|Executed|Recorded/.test(s) ? 'badge-good' : 'badge-tan');
const meterColor = (r: number) => (r > 0.8 ? '#84C6B2' : r > 0.3 ? '#D4B38B' : '#C2564A');
const perLabel = computed(() => PERS.find((p) => p[0] === per.value)![1]);
const barY = (w: number, ci: number) => 180 - (CATS.slice(0, ci + 1).reduce((s, k) => s + view.value!.bins[k][w], 0) / view.value!.maxBin) * 160;

function onRow(t: any) {
  if (t.i) openItem(t.i);
  else if (t.go) go(t.go);
}
function setPer(p: 'today' | 'week' | 'month') {
  per.value = p;
  lim.value = 150;
}
const dsPanel = ref<HTMLElement | null>(null);

async function exportTasks() {
  const v = view.value!;
  await exportWorkbook(`action_plan_${per.value}_${v.S}`, `Action plan · ${perLabel.value} · ${v.S}`, [
    {
      name: 'Action plan',
      rows: v.T,
      columns: [
        { header: 'Task', value: (t: any) => t.t, width: 60 },
        { header: 'Item', value: (t: any) => t.i, width: 16 },
        { header: 'Source', value: (t: any) => t.src, width: 24 },
        { header: 'Owner', value: (t: any) => ownName(t.own), width: 14 },
        { header: 'Due', value: (t: any) => t.due, width: 12 },
        { header: 'Status', value: (t: any) => t.st, width: 28 },
        { header: 'Priority', value: (t: any) => t.pri, width: 10 },
      ],
    },
  ]);
}
</script>

<template>
  <div v-if="view && control">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap gap-2">
        <button v-for="[k, l] in PERS" :key="k" class="btn btn-sm" :class="per === k ? '' : 'btn-quiet'" @click="setPer(k)">{{ l }}</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="own" class="input h-8 w-auto text-[13px]" aria-label="Owner">
          <option value="">All owners</option>
          <option v-for="k in Object.keys(engine?.OWN ?? {})" :key="k" :value="k">{{ ownName(k) }}</option>
        </select>
        <select v-model="pri" class="input h-8 w-auto text-[13px]" aria-label="Priority">
          <option value="">All priorities</option>
          <option value="P1">High</option><option value="P2">Medium</option><option value="P3">Low</option>
        </select>
        <select v-model="src" class="input h-8 w-auto max-w-56 text-[13px]" aria-label="Source">
          <option value="">All sources</option>
          <option v-for="x in view.SRCS" :key="x" :value="x">{{ x }}</option>
        </select>
      </div>
    </div>

    <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <button class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised" :class="pri === 'P1' ? 'border-ink' : ''" @click="pri = pri === 'P1' ? '' : 'P1'">
        <span class="text-[13px] text-ink-2">Actions due</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(view.T.length) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">High priority {{ fmt(view.T0.filter((t: any) => t.pri === 'P1').length) }} · {{ pri === 'P1' ? 'show all' : 'show high only' }}</span>
      </button>
      <button class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised" @click="go('appr')">
        <span class="text-[13px] text-ink-2">Decisions awaiting an approval record</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(view.appr) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">Open the decision log</span>
      </button>
      <div class="card card-pad flex min-h-[116px] flex-col">
        <span class="text-[13px] text-ink-2">Items under review</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(view.itemsUnder) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">{{ view.hasV ? fmt(view.val) + ' SAR stock value' : 'Value needs the cost file' }}</span>
      </div>
      <button class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised" @click="dsPanel?.scrollIntoView({ behavior: 'smooth' })">
        <span class="text-[13px] text-ink-2">Data sources to update</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="view.stale ? 'text-bad' : ''">{{ fmt(view.stale) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">of {{ view.avail }} sources · see details</span>
      </button>
    </div>

    <!-- Priorities -->
    <div class="card card-pad mb-6">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-[17px] font-semibold">Priorities {{ perLabel.toLowerCase() }} ({{ fmt(view.T.length) }})</h2>
        <div class="flex items-center gap-3">
          <span class="text-[13px] text-ink-3">{{ view.whf ? 'Warehouse ' + view.whf : 'All warehouses' }}</span>
          <button class="btn btn-quiet btn-sm gap-2" :disabled="!view.T.length" @click="exportTasks"><Download :size="14" :stroke-width="1.5" />Export</button>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th class="num">#</th><th>Task</th><th>Source</th><th>Owner</th><th class="num">Due</th><th>Status</th><th>Priority</th></tr></thead>
          <tbody>
            <tr v-for="(t, j) in view.T.slice(0, lim)" :key="j" :class="t.i || t.go ? 'cursor-pointer hover:bg-raised' : ''" @click="onRow(t)">
              <td class="num text-ink-3">{{ j + 1 }}</td>
              <td class="min-w-64 font-medium">{{ t.t }}</td>
              <td class="text-ink-2">{{ t.src }}</td>
              <td>{{ ownName(t.own) }}</td>
              <td class="num whitespace-nowrap">{{ fmtDate(t.due) }}<span v-if="t.due < view.S" class="badge badge-bad ml-2">Late</span></td>
              <td><span class="badge" :class="stTone(t.st)">{{ t.st }}</span></td>
              <td><span class="badge" :class="t.pri === 'P1' ? 'badge-bad' : t.pri === 'P2' ? 'badge-tan' : ''">{{ PRI_LABEL[t.pri] }}</span></td>
            </tr>
            <tr v-if="!view.T.length"><td colspan="7" class="text-ink-3">No tasks in this period.</td></tr>
          </tbody>
        </table>
      </div>
      <div v-if="view.T.length > lim" class="mt-3 text-center">
        <button class="btn btn-quiet btn-sm" @click="lim += 150">Show more ({{ fmt(view.T.length - lim) }})</button>
      </div>
    </div>

    <div class="mb-6 grid gap-6 lg:grid-cols-2">
      <!-- Planned deliveries -->
      <div class="card card-pad">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-[17px] font-semibold">Planned deliveries</h2>
          <span class="text-[13px] text-ink-3">{{ view.byValue ? 'by value (SAR)' : 'PO line count' }} · 8 weeks</span>
        </div>
        <svg viewBox="0 0 400 200" class="h-auto w-full" role="img" aria-label="Planned deliveries by week">
          <line x1="0" y1="180" x2="400" y2="180" stroke="#e5ddd2" />
          <g v-for="w in 8" :key="w">
            <template v-for="(c, ci) in CATS" :key="c">
              <rect v-if="view.bins[c][w - 1] > 0" :x="(w - 1) * 50 + 14" width="22" :y="barY(w - 1, ci)" :height="(view.bins[c][w - 1] / view.maxBin) * 160" :fill="CAT_COLOR[c]">
                <title>Week {{ w }}{{ w === 8 ? '+' : '' }} · {{ catName(c) }}: {{ fmt(view.bins[c][w - 1]) }}</title>
              </rect>
            </template>
            <text :x="(w - 1) * 50 + 25" y="196" text-anchor="middle" font-size="11" fill="#7a7368">W{{ w }}{{ w === 8 ? '+' : '' }}</text>
            <text v-if="view.totals[w - 1]" :x="(w - 1) * 50 + 25" :y="174 - (view.totals[w - 1] / view.maxBin) * 160" text-anchor="middle" font-size="10" fill="#7a7368">{{ fmt(view.totals[w - 1]) }}</text>
          </g>
        </svg>
        <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
          <span v-for="c in CATS" :key="c" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" :style="{ background: CAT_COLOR[c] }" />{{ catName(c) }}</span>
        </div>
        <p class="hint mt-3">Week 1 includes {{ fmt(view.late) }} late lines with no confirmed date. Confirmed = delivery notice or approved plan.</p>
      </div>

      <!-- Need and supply gateway -->
      <div class="card card-pad">
        <h2 class="mb-1 text-[17px] font-semibold">Need and supply gateway</h2>
        <p class="mb-4 text-sm text-ink-2">Before buying: can a transfer, a delivery reschedule, or reducing an open PO solve it?</p>
        <div class="grid grid-cols-2 gap-3">
          <button v-for="[l, n, g] in view.port" :key="l" class="rounded-xl border border-line p-4 text-left hover:bg-raised" @click="go(g)">
            <span class="text-[13px] text-ink-2">{{ l }}</span>
            <span class="mt-1 block text-[22px] font-medium tabular-nums">{{ fmt(n) }}</span>
          </button>
        </div>
      </div>
    </div>

    <div class="mb-6 grid gap-6 lg:grid-cols-2">
      <!-- Supplier follow-up -->
      <div class="card card-pad">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-[17px] font-semibold">Supplier follow-up</h2>
          <span class="text-[13px] text-ink-3">most delayed suppliers</span>
        </div>
        <div class="overflow-x-auto">
          <table class="table">
            <thead><tr><th>Supplier</th><th class="num">Open lines</th><th class="num">Late</th><th class="num">Oldest date</th><th class="num">Near stockout</th><th class="num">Overstocked</th></tr></thead>
            <tbody>
              <tr v-for="o in view.SUP" :key="o.s">
                <td class="min-w-40">{{ o.s }}</td>
                <td class="num">{{ fmt(o.lines) }}</td>
                <td class="num"><span :class="o.late ? 'font-medium text-bad' : ''">{{ fmt(o.late) }}</span></td>
                <td class="num whitespace-nowrap">{{ o.oldest ? fmtDate(o.oldest) : '—' }}</td>
                <td class="num">{{ fmt(o.so.size) }}</td>
                <td class="num">{{ fmt(o.ov.size) }}</td>
              </tr>
              <tr v-if="!view.SUP.length"><td colspan="6" class="text-ink-3">No open purchase orders.</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Data sources -->
      <div ref="dsPanel" class="card card-pad scroll-mt-4">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-[17px] font-semibold">Data sources</h2>
          <span class="text-[13px] text-ink-3">Incomplete data = incomplete recommendation</span>
        </div>
        <div class="overflow-x-auto">
          <table class="table">
            <thead><tr><th>Source</th><th class="num">Last update</th><th>Status</th><th>Owner</th></tr></thead>
            <tbody>
              <tr v-for="x in view.DS" :key="x.n">
                <td>{{ x.n }}</td>
                <td class="num whitespace-nowrap">{{ x.d || '—' }}</td>
                <td><span class="badge" :class="x.na ? '' : x.stale ? 'badge-bad' : 'badge-good'">{{ x.na ? 'Not available' : x.stale ? 'Needs update' : 'Up to date' }}</span></td>
                <td>{{ ownName(x.own) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Stock health trend -->
    <div class="card card-pad mb-6">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[17px] font-semibold">Stock health trend</h2>
        <span class="text-[13px] text-ink-3">builds day by day from uploaded data</span>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Day</th><th class="num">Near stockout</th><th class="num">Overstock</th><th class="num">Slow</th><th class="num">Healthy</th><th class="num">Total quantity</th><th class="num">Capacity used</th></tr></thead>
          <tbody>
            <tr v-for="k in trend" :key="k.d">
              <td class="whitespace-nowrap">{{ fmtDate(k.d) }}</td>
              <td class="num">{{ fmt(k.so) }}</td>
              <td class="num">{{ fmt(k.ov) }}</td>
              <td class="num">{{ fmt(k.a) }}</td>
              <td class="num">{{ fmt(k.ok) }}</td>
              <td class="num">{{ fmt(k.stq) }}</td>
              <td class="num">{{ k.util == null ? '—' : fmt(k.util, 1) + '%' }}</td>
            </tr>
            <tr v-if="!trend.length"><td colspan="7" class="text-ink-3">No days recorded yet.</td></tr>
          </tbody>
        </table>
      </div>
      <p v-if="trend.length < 2" class="hint mt-3">Only one day so far; the trend appears after more days are uploaded.</p>
    </div>

    <!-- Control and data quality -->
    <h2 class="mb-3 text-[17px] font-semibold">Control and data quality</h2>
    <div class="grid gap-6 lg:grid-cols-2">
      <div class="card card-pad">
        <h3 class="mb-3 font-medium">Value protection</h3>
        <div v-for="[l, k] in control.value" :key="l" class="mb-3 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
          <span class="text-sm text-ink-2">{{ l }}</span>
          <span class="text-sm font-medium tabular-nums">{{ fmt(k) }}</span>
          <span class="col-span-2 h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full rounded-full bg-tan" :style="{ width: (k / control.n) * 100 + '%' }" /></span>
        </div>
        <p class="hint">Opportunities: merge duplicate POs, follow up suppliers on late ones, and correct unusual quantities before any financial calculation.</p>
      </div>
      <div class="card card-pad">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-medium">Movement class (FSN)</h3>
          <span class="text-[13px] text-ink-3">by issuing weeks out of the last 16</span>
        </div>
        <div class="flex h-8 overflow-hidden rounded-lg">
          <span
            v-for="[k, , v, c] in control.fsn.filter((f) => f[2])"
            :key="k"
            class="grid place-items-center overflow-hidden text-xs font-medium whitespace-nowrap tabular-nums"
            :class="k === 'F' ? 'text-white' : 'text-ink'"
            :style="{ width: (v / control.n) * 100 + '%', background: c }"
            :title="`${k}: ${v}`"
          >{{ k }} · {{ fmt(v) }}</span>
        </div>
        <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
          <span v-for="[k, l, , c] in control.fsn" :key="k" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" :style="{ background: c }" />{{ l }}</span>
        </div>
        <p class="hint mt-3">
          {{ control.hasCost ? 'ABC by value is in Financial impact (from the cost file).' : 'ABC by value needs the item-cost file; until then, issue regularity focuses attention on fast movers.' }}
        </p>
      </div>
      <div class="card card-pad lg:col-span-2">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">Data completeness</h3>
          <span class="badge">Incomplete data: incomplete recommendation</span>
        </div>
        <div class="grid gap-x-8 sm:grid-cols-2">
          <div v-for="[l, k, d] in control.complete" :key="l" class="mb-3 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
            <span class="text-sm text-ink-2">{{ l }}</span>
            <span class="text-sm font-medium tabular-nums">{{ fmt((k / d) * 100) }}%</span>
            <span class="col-span-2 h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full rounded-full" :style="{ width: (k / d) * 100 + '%', background: meterColor(k / d) }" /></span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
