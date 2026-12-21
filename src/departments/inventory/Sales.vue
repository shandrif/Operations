<script setup lang="ts">
import { computed, h, reactive, ref, watch, type FunctionalComponent } from 'vue';
import { RouterLink } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import Modal from '@/components/Modal.vue';
import { useEngine } from './engine';

// The artifact's "B2B sales" tab (renderSales, salesModel, openSalesLines). Company-wide: the report has no warehouse.
const { engine, version } = useEngine();

const Bar: FunctionalComponent<{ label: string; pct: number; value: string; onClick?: () => void }> = (p) =>
  h('button', { class: 'grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-3 rounded py-1 text-left text-[13px] hover:bg-raised', onClick: p.onClick }, [
    h('span', { class: 'truncate text-ink-2', title: p.label }, p.label),
    h('span', { class: 'h-2 overflow-hidden rounded-full bg-raised' }, [h('span', { class: 'block h-full rounded-full bg-teal', style: { width: Math.max(0, Math.min(100, p.pct)) + '%' } })]),
    h('span', { class: 'text-right font-medium tabular-nums' }, p.value),
  ]);

// The artifact's filters (SLV)
const E0: any = engine.value; // a Home tile may have picked a month, customer or item
const f = reactive({ m: E0?.SLV.m ?? '', c: E0?.SLV.c ?? '', i: E0?.SLV.i ?? '', top: 'y', sortI: 'net', sortC: 'net', limI: 25, limC: 25 });
const set = (o: Partial<typeof f>) => Object.assign(f, o);
const clear = () => set({ m: '', c: '', i: '' });

const VN = (x: number) => (Math.abs(x) >= 1e6 ? fmt(x / 1e6, 2) : Math.abs(x) >= 1e3 ? fmt(x / 1e3, 0) : fmt(Math.round(x)));
const VU = (x: number) => (Math.abs(x) >= 1e6 ? 'M SAR' : Math.abs(x) >= 1e3 ? 'k SAR' : 'SAR');
const pct = (g: number | null) => (g == null ? '—' : (g >= 0 ? '+' : '') + fmt(g, 1) + '%');

const S = computed(() => {
  version.value;
  const E: any = engine.value;
  return E ? E.salesModel() : null;
});

// A month, customer or item that is not in the latest upload is dropped from the selection
watch(S, (s: any) => {
  if (!s) return;
  if (f.m && !s.months.includes(f.m)) f.m = '';
  if (f.c && !s.CU[f.c]) f.c = '';
  if (f.i && !s.IT[f.i]) f.i = '';
});
const scrollTo = (x: number, y: number) => window.scrollTo(x, y);

const view = computed(() => {
  version.value;
  const E: any = engine.value;
  const s: any = S.value;
  if (!E || !s) return null;
  const mn = (m: string) => E.slMonthName(m) as string;
  const F = { c: f.c, i: f.i };
  const ser: [string, number][] = E.slSeries(s, F);
  const full = ser.filter((x) => x[0] !== s.partial);
  const fullMs: string[] = s.months.filter((m: string) => m !== s.partial);
  const selM: string = f.m || fullMs[fullMs.length - 1] || s.months[s.months.length - 1];
  const k0 = s.months.indexOf(selM);
  const prevM: string | null = k0 > 0 ? s.months[k0 - 1] : null;
  const per: any[] = E.slRows(s, { m: f.m, c: F.c, i: F.i });
  const net = per.reduce((t, r) => t + r[4], 0),
    qty = per.reduce((t, r) => t + r[3], 0),
    cn = per.filter((r) => r[8] === 'cn').reduce((t, r) => t + r[4], 0),
    adj = per.reduce((t, r) => t + r[6], 0),
    gross = per.reduce((t, r) => t + r[5], 0);
  const mv = (m: string) => (ser.find((x) => x[0] === m) || [0, 0])[1];
  const gM = prevM ? E.slPct(mv(selM), mv(prevM)) : null;
  const avg = full.length ? full.reduce((t, x) => t + x[1], 0) / full.length : 0;
  const fs = full.filter((x) => x[1] > 0);
  const cmg = fs.length >= 2 ? (Math.pow(fs[fs.length - 1][1] / fs[0][1], 1 / (s.months.indexOf(fs[fs.length - 1][0]) - s.months.indexOf(fs[0][0]))) - 1) * 100 : null;
  const scope = [f.c, f.i ? s.IT[f.i].n : ''].filter(Boolean).join(' · ') || 'all customers and items';
  const perT = f.m ? mn(f.m) + (f.m === s.partial ? ` (to ${s.last})` : '') : `year to date, to ${s.last}`;

  const IL: any[] = Object.values(s.IT),
    CL: any[] = Object.values(s.CU);
  const lastFull: string[] = s.months.filter((m: string) => m !== s.partial);
  const lf = lastFull[lastFull.length - 1],
    lf2 = lastFull[lastFull.length - 2];
  const prep = (L: any[], valf: (o: any) => number) =>
    L.map((o) => ({ o, v: valf(o), a: lastFull.reduce((t, m) => t + (o.byM[m] || 0), 0) / (lastFull.length || 1), g: lf && lf2 ? E.slPct(o.byM[lf] || 0, o.byM[lf2] || 0) : null }));
  const sortF: Record<string, (a: any, b: any) => number> = { net: (a, b) => b.v - a.v, g: (a, b) => (b.g ?? -1e9) - (a.g ?? -1e9), avg: (a, b) => b.a - a.a, q: (a, b) => b.o.q - a.o.q };
  const valM = (o: any) => (f.m ? o.byM[f.m] || 0 : o.net);
  const IT3 = prep(IL.filter((o) => !f.c || s.CU[f.c].items[o.k] != null), valM).filter((x) => x.v !== 0 || !f.m).sort(sortF[f.sortI] || sortF.net);
  const CU3 = prep(CL.filter((o) => !f.i || s.IT[f.i].cust[o.c] != null), valM).filter((x) => x.v !== 0 || !f.m).sort(sortF[f.sortC] || sortF.net);
  const totI = IT3.reduce((t, x) => t + x.v, 0) || 1,
    totC = CU3.reduce((t, x) => t + x.v, 0) || 1;

  // top 10 (year / selected month / monthly average)
  const top = (list: [any, number, Record<string, number>][]) => {
    const ms = s.months.filter((m: string) => m !== s.partial);
    return list
      .map(([o, n, byM]) => [o, f.top === 'y' ? n : f.top === 'm' ? byM[selM] || 0 : ms.reduce((t: number, m: string) => t + (byM[m] || 0), 0) / (ms.length || 1)] as [any, number])
      .filter((x) => x[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  };
  const topI = top(
    IL.filter((o) => o.k !== '__adj' && (!f.c || s.CU[f.c].items[o.k] != null)).map((o) => (f.c ? [o, s.CU[f.c].items[o.k], E.slByM(s, { c: f.c, i: o.k })] : [o, o.net, o.byM]) as [any, number, Record<string, number>]),
  );
  const topC = top(CL.filter((o) => !f.i || s.IT[f.i].cust[o.c] != null).map((o) => (f.i ? [o, s.IT[f.i].cust[o.c], E.slByM(s, { c: o.c, i: f.i })] : [o, o.net, o.byM]) as [any, number, Record<string, number>]));

  // by month
  const byMonth = s.months.map((m: string, k: number) => {
    const rs: any[] = E.slRows(s, { m, c: F.c, i: F.i });
    const n2 = rs.reduce((t, r) => t + r[4], 0);
    const ti: Record<string, number> = {};
    rs.forEach((r) => {
      if (E.SLADJ.test(r[2] || '')) return;
      const kk = E.slKey(r[2]);
      ti[kk] = (ti[kk] || 0) + r[4];
    });
    const tb = Object.entries(ti).sort((a, b) => b[1] - a[1])[0];
    return {
      m,
      name: mn(m),
      partial: m === s.partial,
      net: n2,
      g: k ? E.slPct(n2, ser[k - 1][1]) : null,
      q: rs.reduce((t, r) => t + r[3], 0),
      inv: new Set(rs.map((r) => r[10])).size,
      cust: new Set(rs.map((r) => r[1])).size,
      items: new Set(rs.map((r) => E.slKey(r[2]))).size,
      ret: rs.filter((r) => r[8] === 'cn').reduce((t, r) => t + r[4], 0),
      top: tb ? (s.IT[tb[0]] ? s.IT[tb[0]].n : tb[0]) : '—',
    };
  });
  const gs = ser.map((x, k) => (k ? E.slPct(x[1], ser[k - 1][1]) : null) as number | null);
  return {
    s, mn, ser, gs, selM, prevM, net, qty, cn, adj, gross, gM, avg, cmg, fs, full, scope, perT, IL, CL, IT3, CU3, totI, totC, lf, lf2, topI, topC, byMonth,
    sumSer: ser.reduce((t, x) => t + x[1], 0),
  };
});

// ---------- monthly chart: bars = net sales, line = growth ----------
const chart = computed(() => {
  const v = view.value;
  if (!v) return null;
  const W = 720,
    H = 300,
    pad = { t: 16, r: 48, b: 28, l: 56 };
  const n = v.ser.length;
  const maxV = Math.max(1, ...v.ser.map((x) => x[1]));
  const gv = v.gs.filter((g): g is number => g != null);
  const gMin = Math.min(0, ...gv),
    gMax = Math.max(0, ...gv, 1);
  const bw = (W - pad.l - pad.r) / Math.max(1, n);
  const x = (i: number) => pad.l + bw * i + bw / 2;
  const y = (val: number) => pad.t + (1 - val / maxV) * (H - pad.t - pad.b);
  const y2 = (g: number) => pad.t + (1 - (g - gMin) / (gMax - gMin || 1)) * (H - pad.t - pad.b);
  let d = '';
  let pen = false;
  v.gs.forEach((g, i) => {
    if (g == null) return;
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y2(g).toFixed(1)} `;
    pen = true;
  });
  const ticks = [0, 0.5, 1].map((t) => maxV * t);
  return { W, H, pad, bw, x, y, y2, d, ticks, gMin, gMax };
});
const sl = (x: number) => (Math.abs(x) >= 1e6 ? fmt(x / 1e6, 1) + 'M' : Math.abs(x) >= 1e3 ? fmt(x / 1e3, 0) + 'k' : fmt(Math.round(x)));
const hover = ref<number | null>(null);

// ---------- invoice lines (openSalesLines) ----------
const lines = ref<{ m?: string; c?: string; i?: string; t?: string } | null>(null);
const lim = ref(150);
function openLines(o: { m?: string; c?: string; i?: string; t?: string }) {
  lim.value = 150;
  lines.value = { m: f.m, c: f.c, i: f.i, ...o };
}
const TT: Record<string, string> = { s: 'Invoice', cn: 'Credit note (return)', dn: 'Debit note' };
const ld = computed(() => {
  version.value;
  const E: any = engine.value;
  const s: any = S.value;
  const q = lines.value;
  if (!E || !s || !q) return null;
  let L: any[] = E.slRows(s, q);
  if (q.t) L = L.filter((r) => r[8] === q.t);
  L = L.slice().sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : Math.abs(b[4]) - Math.abs(a[4])));
  const sum = (ix: number) => L.reduce((t, r) => t + r[ix], 0);
  const net = sum(4);
  const by = (ix: number) => {
    const o: Record<string, number> = {};
    L.forEach((r) => {
      const k = ix === 2 ? (E.SLADJ.test(r[2] || '') ? '__adj' : E.slKey(r[2])) : r[ix];
      o[k] = (o[k] || 0) + r[4];
    });
    return Object.entries(o)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  };
  const title = [q.m ? E.slMonthName(q.m) : 'whole year', q.c || '', q.i ? s.IT[q.i].n : '', q.t === 'cn' ? 'returns' : ''].filter(Boolean).join(' · ');
  return {
    L, net, q: sum(3), gross: sum(5), adj: sum(6), vat: sum(7), inv: new Set(L.map((r) => r[10])).size, title,
    byI: q.i ? [] : by(2).map(([k, v]) => [s.IT[k] ? s.IT[k].n : k, v] as [string, number]),
    byC: q.c ? [] : by(1),
    clean: (d: string) => E.slClean(d) as string,
  };
});
function exportLines() {
  const d = ld.value;
  const s: any = S.value;
  if (!d || !s) return;
  exportWorkbook(`B2B sales ${lines.value?.m || 'ytd'} ${s.last}`, `Sales invoices — ${d.title}`, [
    {
      name: 'Invoice lines',
      rows: d.L,
      columns: ['Transaction Date', 'Bill-to Customer Name', 'Line Description', 'Quantity (net)', 'Net Amount', 'Gross Without VAT', 'Price Adjustment', 'VAT_Amount', 'Type', 'Sales Order Number', 'Transaction Number'].map((header, ix) => ({
        header,
        value: (r: any) => r[ix],
        width: ix === 1 || ix === 2 ? 36 : 14,
        format: ix >= 3 && ix <= 7 ? '#,##0.00' : undefined,
      })),
    },
  ]);
}
const sortIcon = (cur: string, k: string) => (cur === k ? ' ▼' : '');
const seg = (on: boolean) => (on ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink');
</script>

<template>
  <p v-if="!engine" class="text-ink-3">Loading…</p>
  <section v-else-if="!view" class="card card-pad text-center">
    <h2 class="text-[17px] font-semibold">No sales data yet</h2>
    <p class="mt-2 text-ink-2">Upload the Oracle B2B sales report (Receivables Invoice Lines) in Uploads.</p>
    <RouterLink to="/d/inventory/upload" class="btn mt-4">Go to Uploads</RouterLink>
  </section>
  <template v-else>
    <p class="mb-4 max-w-3xl text-ink-2">From the Oracle B2B invoice report (Receivables Invoice Lines). Value = net amount without VAT after discounts; credit notes (returns) are deducted. The report has no warehouse, so figures are company-wide. Click any figure for the invoices behind it.</p>
    <p class="mb-4 text-[13px] text-ink-3">Last upload <span class="text-ink">{{ view.s.date || '—' }}</span> · last invoice <span class="text-ink">{{ view.s.last }}</span> · {{ fmt(view.s.R.length) }} invoice lines</p>

    <div class="mb-2 flex flex-wrap items-center gap-2">
      <select v-model="f.m" class="input h-9 w-auto text-[13px]" aria-label="Month">
        <option value="">Whole year (to date)</option>
        <option v-for="m in view.s.months.slice().reverse()" :key="m" :value="m">{{ view.mn(m) }}{{ m === view.s.partial ? ' — partial' : '' }}</option>
      </select>
      <select v-model="f.c" class="input h-9 w-auto max-w-[280px] text-[13px]" aria-label="Customer">
        <option value="">All customers ({{ fmt(view.CL.length) }})</option>
        <option v-for="o in view.CL.slice().sort((a: any, b: any) => b.net - a.net)" :key="o.c" :value="o.c">{{ o.c }}</option>
      </select>
      <select v-model="f.i" class="input h-9 w-auto max-w-[320px] text-[13px]" aria-label="Item">
        <option value="">All items ({{ fmt(view.IL.length) }})</option>
        <option v-for="o in view.IL.slice().sort((a: any, b: any) => b.net - a.net)" :key="o.k" :value="o.k">{{ o.n }}</option>
      </select>
      <button v-if="f.m || f.c || f.i" class="btn btn-quiet btn-sm" @click="clear">Clear</button>
    </div>
    <p class="mb-6 text-[13px] text-ink-3">Scope: <span class="font-medium text-ink">{{ view.scope }}</span> · {{ view.perT }}</p>

    <div class="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      <button class="card card-pad text-left hover:bg-raised" @click="openLines({})">
        <p class="text-[13px] text-ink-2">Net sales</p><p class="mt-2 text-2xl font-medium tabular-nums">{{ VN(view.net) }}</p><p class="mt-1 text-xs text-ink-3">{{ VU(view.net) }} · {{ view.perT }}</p>
      </button>
      <button class="card card-pad text-left hover:bg-raised" @click="openLines({ m: view.selM })">
        <p class="text-[13px] text-ink-2">Growth vs previous month</p><p class="mt-2 text-2xl font-medium tabular-nums" :class="view.gM != null && view.gM < 0 ? 'text-bad' : ''">{{ pct(view.gM) }}</p>
        <p class="mt-1 text-xs text-ink-3">{{ view.prevM ? `${view.mn(view.selM)}${view.selM === view.s.partial ? ' (partial)' : ''} vs ${view.mn(view.prevM)}` : '' }}</p>
      </button>
      <div class="card card-pad"><p class="text-[13px] text-ink-2">Average monthly sales</p><p class="mt-2 text-2xl font-medium tabular-nums">{{ VN(view.avg) }}</p><p class="mt-1 text-xs text-ink-3">{{ VU(view.avg) }} · {{ fmt(view.full.length) }} full months</p></div>
      <div class="card card-pad">
        <p class="text-[13px] text-ink-2">Average monthly growth (compound)</p><p class="mt-2 text-2xl font-medium tabular-nums">{{ pct(view.cmg) }}</p>
        <p class="mt-1 text-xs text-ink-3">{{ view.fs.length >= 2 ? `${view.mn(view.fs[0][0])} → ${view.mn(view.fs[view.fs.length - 1][0])}` : '' }}</p>
      </div>
      <button class="card card-pad text-left hover:bg-raised" @click="openLines({})"><p class="text-[13px] text-ink-2">Quantity sold</p><p class="mt-2 text-2xl font-medium tabular-nums">{{ fmt(Math.round(view.qty)) }}</p><p class="mt-1 text-xs text-ink-3">units (net of returns)</p></button>
      <button class="card card-pad text-left hover:bg-raised" @click="openLines({ t: 'cn' })">
        <p class="text-[13px] text-ink-2">Returns (credit notes)</p><p class="mt-2 text-2xl font-medium tabular-nums" :class="view.cn ? 'text-bad' : ''">{{ VN(-view.cn) }}</p>
        <p class="mt-1 text-xs text-ink-3">{{ VU(-view.cn) }} · {{ view.net ? fmt((-view.cn / (view.net - view.cn)) * 100, 1) : 0 }}% of sales</p>
      </button>
      <button class="card card-pad text-left hover:bg-raised" @click="openLines({})">
        <p class="text-[13px] text-ink-2">Price adjustments</p><p class="mt-2 text-2xl font-medium tabular-nums">{{ VN(-view.adj) }}</p><p class="mt-1 text-xs text-ink-3">{{ VU(-view.adj) }} · {{ view.gross ? fmt((-view.adj / view.gross) * 100, 1) : 0 }}% of gross</p>
      </button>
    </div>

    <!-- monthly chart -->
    <section v-if="chart" class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Monthly sales and growth — {{ view.scope }}</h2>
        <span class="text-[13px] text-ink-3">click a month to select it<template v-if="view.s.partial"> · {{ view.mn(view.s.partial) }} is partial to {{ view.s.last }}</template></span>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-4 text-[13px] text-ink-2">
        <span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-teal" />Net sales (SAR)</span>
        <span class="flex items-center gap-2"><span class="h-0.5 w-4 rounded-full bg-bad" />Growth vs previous month</span>
        <span v-if="hover != null" class="ml-auto rounded-full bg-good-soft px-2.5 py-0.5 text-xs text-good tabular-nums">{{ view.mn(view.ser[hover][0]) }} · {{ fmt(Math.round(view.ser[hover][1])) }} SAR · {{ pct(view.gs[hover]) }}</span>
      </div>
      <div class="overflow-x-auto">
        <svg :viewBox="`0 0 ${chart.W} ${chart.H}`" class="mt-2 w-full min-w-[560px]" role="img" aria-label="Monthly net sales and growth" @mouseleave="hover = null">
          <g v-for="t in chart.ticks" :key="t">
            <line :x1="chart.pad.l" :x2="chart.W - chart.pad.r" :y1="chart.y(t)" :y2="chart.y(t)" class="stroke-line" />
            <text :x="chart.pad.l - 8" :y="chart.y(t) + 4" text-anchor="end" class="fill-ink-3 text-[11px] tabular-nums">{{ sl(t) }}</text>
          </g>
          <text :x="chart.W - chart.pad.r + 8" :y="chart.y2(chart.gMax) + 4" class="fill-ink-3 text-[11px]">{{ fmt(chart.gMax) }}%</text>
          <text :x="chart.W - chart.pad.r + 8" :y="chart.y2(chart.gMin) + 4" class="fill-ink-3 text-[11px]">{{ fmt(chart.gMin) }}%</text>
          <g v-for="(x, i) in view.ser" :key="x[0]" class="cursor-pointer" @mouseenter="hover = i" @click="set({ m: f.m === x[0] ? '' : x[0] })">
            <rect :x="chart.pad.l + chart.bw * i" :y="chart.pad.t" :width="chart.bw" :height="chart.H - chart.pad.t - chart.pad.b" fill="transparent" />
            <rect
              :x="chart.x(i) - chart.bw * 0.32"
              :y="chart.y(Math.max(0, x[1]))"
              :width="chart.bw * 0.64"
              :height="Math.max(0, chart.y(0) - chart.y(Math.max(0, x[1])))"
              rx="3"
              :fill="x[0] === f.m ? '#2B8A74' : '#84C6B2'"
              :fill-opacity="x[0] === view.s.partial && x[0] !== f.m ? 0.45 : 1"
            />
            <text :x="chart.x(i)" :y="chart.H - 8" text-anchor="middle" class="fill-ink-3 text-[11px]">{{ view.mn(x[0]).slice(0, 3) }}</text>
          </g>
          <path :d="chart.d" fill="none" stroke="#C2564A" stroke-width="2" stroke-linejoin="round" />
          <template v-for="(g, i) in view.gs" :key="'g' + i"><circle v-if="g != null" :cx="chart.x(i)" :cy="chart.y2(g)" r="3.5" fill="#C2564A" /></template>
        </svg>
      </div>
    </section>

    <!-- top 10 -->
    <div class="mb-6 grid gap-6 lg:grid-cols-2">
      <section class="card card-pad">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-[17px] font-semibold">Top 10 items by value</h2>
          <div class="inline-flex rounded-lg border border-line-strong p-0.5 text-[13px]">
            <button class="rounded-md px-3 py-1" :class="seg(f.top === 'y')" @click="f.top = 'y'">Year</button>
            <button class="rounded-md px-3 py-1" :class="seg(f.top === 'm')" @click="f.top = 'm'">{{ view.mn(view.selM) }}</button>
            <button class="rounded-md px-3 py-1" :class="seg(f.top === 'avg')" @click="f.top = 'avg'">Monthly avg</button>
          </div>
        </div>
        <div class="mt-3">
          <Bar v-for="[o, v] in view.topI" :key="o.k" :label="o.n" :pct="(v / (view.topI[0]?.[1] || 1)) * 100" :value="sl(v)" @click="set({ i: o.k })" />
          <p v-if="!view.topI.length" class="text-[13px] text-ink-3">No sales.</p>
        </div>
      </section>
      <section class="card card-pad">
        <div class="flex flex-wrap items-baseline justify-between gap-3">
          <h2 class="text-[17px] font-semibold">Top 10 customers by value</h2>
          <span class="text-[13px] text-ink-3">{{ f.top === 'y' ? 'year' : f.top === 'm' ? view.mn(view.selM) : 'monthly average' }}</span>
        </div>
        <div class="mt-3">
          <Bar v-for="[o, v] in view.topC" :key="o.c" :label="o.c" :pct="(v / (view.topC[0]?.[1] || 1)) * 100" :value="sl(v)" @click="set({ c: o.c })" />
          <p v-if="!view.topC.length" class="text-[13px] text-ink-3">No sales.</p>
        </div>
      </section>
    </div>

    <!-- by month -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Sales by month</h2>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Month</th><th class="num">Net sales (SAR)</th><th class="num">Growth</th><th class="num">Qty</th><th class="num">Invoices</th><th class="num">Customers</th><th class="num">Items</th><th class="num">Returns</th><th>Top item</th></tr></thead>
          <tbody>
            <tr v-for="r in view.byMonth" :key="r.m" class="cursor-pointer hover:bg-raised" :class="f.m === r.m ? 'bg-raised' : ''" @click="set({ m: r.m })">
              <td class="py-2"><span class="font-medium">{{ r.name }}</span><span v-if="r.partial" class="block text-xs text-ink-3">partial to {{ view.s.last }}</span></td>
              <td class="num"><button class="underline decoration-dotted" @click.stop="openLines({ m: r.m })">{{ fmt(Math.round(r.net)) }}</button></td>
              <td class="num" :class="r.g == null ? '' : r.g >= 0 ? 'text-good' : 'text-bad'">{{ pct(r.g) }}</td>
              <td class="num">{{ fmt(Math.round(r.q)) }}</td>
              <td class="num">{{ fmt(r.inv) }}</td>
              <td class="num">{{ fmt(r.cust) }}</td>
              <td class="num">{{ fmt(r.items) }}</td>
              <td class="num">{{ r.ret ? fmt(Math.round(-r.ret)) : '—' }}</td>
              <td class="max-w-[260px] truncate text-[13px]">{{ r.top }}</td>
            </tr>
            <tr class="font-medium"><td>Total</td><td class="num">{{ fmt(Math.round(view.sumSer)) }}</td><td class="num">{{ view.cmg == null ? '' : 'avg ' + pct(view.cmg) }}</td><td colspan="6" /></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- by item -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Sales by item</h2>
        <span class="text-[13px] text-ink-3">{{ view.perT }}{{ f.c ? ' · ' + f.c : '' }} · click an item for its monthly growth and customers</span>
      </div>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item</th>
              <th class="num"><button @click="f.sortI = 'net'">Net value (SAR){{ sortIcon(f.sortI, 'net') }}</button></th>
              <th class="num">Share</th>
              <th class="num"><button @click="f.sortI = 'q'">Qty{{ sortIcon(f.sortI, 'q') }}</button></th>
              <th class="num"><button @click="f.sortI = 'avg'">Monthly avg{{ sortIcon(f.sortI, 'avg') }}</button></th>
              <th class="num">{{ view.lf ? view.mn(view.lf) : '' }}</th>
              <th class="num"><button @click="f.sortI = 'g'">Growth{{ sortIcon(f.sortI, 'g') }}</button></th>
              <th class="num">Customers</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="x in view.IT3.slice(0, f.limI)" :key="x.o.k" class="cursor-pointer hover:bg-raised" @click="set({ i: x.o.k }); scrollTo(0, 0)">
              <td class="py-2"><span class="block max-w-[320px] truncate font-medium">{{ x.o.n }}</span><span v-if="x.o.code" class="code">{{ x.o.code }}</span></td>
              <td class="num"><button class="underline decoration-dotted" @click.stop="openLines({ i: x.o.k })">{{ fmt(Math.round(x.v)) }}</button></td>
              <td class="num">{{ fmt((x.v / view.totI) * 100, 1) }}%</td>
              <td class="num">{{ fmt(Math.round(x.o.q)) }}</td>
              <td class="num">{{ fmt(Math.round(x.a)) }}</td>
              <td class="num">{{ fmt(Math.round(x.o.byM[view.lf] || 0)) }}</td>
              <td class="num" :class="x.g == null ? '' : x.g >= 0 ? 'text-good' : 'text-bad'">{{ pct(x.g) }}</td>
              <td class="num">{{ fmt(Object.keys(x.o.cust).length) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="view.IT3.length > f.limI" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="f.limI += 50">Show more ({{ fmt(view.IT3.length - f.limI) }})</button></div>
      <p class="hint mt-3">Growth = {{ view.mn(view.lf) }} vs {{ view.mn(view.lf2) }} (last two full months). Monthly average over full months.</p>
    </section>

    <!-- by customer -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Sales by customer</h2>
        <span class="text-[13px] text-ink-3">{{ view.perT }}{{ f.i ? ' · ' + view.s.IT[f.i].n : '' }} · click a customer for its monthly growth and items</span>
      </div>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Customer</th>
              <th class="num"><button @click="f.sortC = 'net'">Net value (SAR){{ sortIcon(f.sortC, 'net') }}</button></th>
              <th class="num">Share</th>
              <th class="num"><button @click="f.sortC = 'q'">Qty{{ sortIcon(f.sortC, 'q') }}</button></th>
              <th class="num"><button @click="f.sortC = 'avg'">Monthly avg{{ sortIcon(f.sortC, 'avg') }}</button></th>
              <th class="num">{{ view.lf ? view.mn(view.lf) : '' }}</th>
              <th class="num"><button @click="f.sortC = 'g'">Growth{{ sortIcon(f.sortC, 'g') }}</button></th>
              <th class="num">Invoices</th>
              <th class="num">Items</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="x in view.CU3.slice(0, f.limC)" :key="x.o.c" class="cursor-pointer hover:bg-raised" @click="set({ c: x.o.c }); scrollTo(0, 0)">
              <td class="py-2 font-medium">{{ x.o.c }}</td>
              <td class="num"><button class="underline decoration-dotted" @click.stop="openLines({ c: x.o.c })">{{ fmt(Math.round(x.v)) }}</button></td>
              <td class="num">{{ fmt((x.v / view.totC) * 100, 1) }}%</td>
              <td class="num">{{ fmt(Math.round(x.o.q)) }}</td>
              <td class="num">{{ fmt(Math.round(x.a)) }}</td>
              <td class="num">{{ fmt(Math.round(x.o.byM[view.lf] || 0)) }}</td>
              <td class="num" :class="x.g == null ? '' : x.g >= 0 ? 'text-good' : 'text-bad'">{{ pct(x.g) }}</td>
              <td class="num">{{ fmt(x.o.inv.size) }}</td>
              <td class="num">{{ fmt(Object.keys(x.o.items).length) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="view.CU3.length > f.limC" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="f.limC += 50">Show more ({{ fmt(view.CU3.length - f.limC) }})</button></div>
    </section>
  </template>

  <Modal v-if="lines && ld" :title="`Sales invoices — ${ld.title}`" wide @close="lines = null">
    <p class="hint mb-4">B2B Receivables Invoice Lines report · to {{ S?.last }}</p>
    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(Math.round(ld.net)) }}</p><p class="text-xs text-ink-2">Net sales (SAR)</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(Math.round(ld.gross)) }}</p><p class="text-xs text-ink-2">Gross before discount</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(Math.round(-ld.adj)) }}</p><p class="text-xs text-ink-2">Price adjustments</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(Math.round(ld.vat)) }}</p><p class="text-xs text-ink-2">VAT</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(Math.round(ld.q)) }}</p><p class="text-xs text-ink-2">Qty</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(ld.inv) }}</p><p class="text-xs text-ink-2">invoices / notes</p></div>
    </div>
    <p class="mb-4 text-[13px] text-ink-2"><span class="font-medium text-ink">How it is calculated: </span>Net sales = gross without VAT + price adjustments (negative); credit notes are deducted with their value and quantity.</p>
    <div v-if="ld.byI.length > 1" class="mb-4">
      <h3 class="mb-1 text-[15px] font-semibold">By item</h3>
      <Bar v-for="[k, v] in ld.byI" :key="k" :label="k" :pct="ld.net ? (v / ld.net) * 100 : 0" :value="fmt(Math.round(v))" />
    </div>
    <div v-if="ld.byC.length > 1" class="mb-4">
      <h3 class="mb-1 text-[15px] font-semibold">By customer</h3>
      <Bar v-for="[k, v] in ld.byC" :key="k" :label="k" :pct="ld.net ? (v / ld.net) * 100 : 0" :value="fmt(Math.round(v))" />
    </div>
    <div class="mb-2 flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-[15px] font-semibold">Invoice lines</h3>
      <button class="btn btn-quiet btn-sm gap-2" @click="exportLines"><Download :size="14" :stroke-width="1.5" />Download lines</button>
    </div>
    <div class="overflow-x-auto">
      <table class="table">
        <thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Item</th><th class="num">Qty</th><th class="num">Net (SAR)</th><th>Type</th></tr></thead>
        <tbody>
          <tr v-for="(r, j) in ld.L.slice(0, lim)" :key="j">
            <td class="whitespace-nowrap tabular-nums">{{ r[0] }}</td>
            <td class="py-2"><span class="code">{{ r[10] || '' }}</span><span v-if="r[9]" class="block text-xs text-ink-3">SO {{ r[9] }}</span></td>
            <td class="text-[13px]">{{ r[1] }}</td>
            <td class="text-[13px]">{{ ld.clean(r[2]) }}</td>
            <td class="num">{{ fmt(r[3], r[3] % 1 ? 2 : 0) }}</td>
            <td class="num font-medium">{{ fmt(Math.round(r[4] * 100) / 100, 2) }}</td>
            <td class="text-[13px]">{{ TT[r[8]] || r[8] }}<span v-if="r[11] === 'M'" class="block text-xs text-ink-3">manual</span></td>
          </tr>
          <tr v-if="!ld.L.length"><td colspan="7" class="text-ink-3">No lines.</td></tr>
          <tr class="font-medium"><td colspan="4">Total</td><td class="num">{{ fmt(Math.round(ld.q)) }}</td><td class="num">{{ fmt(Math.round(ld.net)) }}</td><td /></tr>
        </tbody>
      </table>
    </div>
    <div v-if="ld.L.length > lim" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="lim += 300">Show more ({{ fmt(ld.L.length - lim) }})</button></div>
  </Modal>
</template>
