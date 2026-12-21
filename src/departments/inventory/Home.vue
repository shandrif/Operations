<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { fmt, fmtDate } from '@/format';
import { exportWorkbook } from '@/excel';
import Modal from '@/components/Modal.vue';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';

// Inventory home (artifact renderSum → homeSimple): value, item status, what needs action for the current role,
// B2B sales, and the latest data. The value by status bar is the screen's one rich moment.
const { engine, version } = useEngine();
const router = useRouter();

// Artifact tab keys → app sections.
const ROUTE: Record<string, string> = { items: 'items', stock: 'stock', mug: 'mugs', decs: 'decisions', camp: 'campaigns', act: 'action', ai: 'assistant', pr: 'pr', plan: 'plans', disp: 'dispatch', age: 'aging', fin: 'finance', sales: 'sales', set: 'settings', cap: 'finance' };
const strip = (h: string) => String(h ?? '').replace(/<br\s*\/?>/g, ' · ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const M = (x: number) => (x >= 1e6 ? fmt(x / 1e6, 2) : fmt(x / 1e3, 0));
const U = (x: number) => (x >= 1e6 ? 'M SAR' : 'k SAR');

interface Tile { label: string; value: string; sub: string; warn?: boolean; go: string }

const H = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const its = E.scopeItems() as any[];
  const role = E.ROLE || 'view';
  const th = E.TH();
  const WHF = E.WHF as string;
  const cnt = (f: (a: any) => boolean) => its.filter(f).length;
  const so = cnt((a) => a.so), ov = cnt((a) => a.ov), sl = cnt((a) => a.isA), nw = cnt((a) => a.isNew), red = its.filter((a) => E.RI[a.i]).length;
  const L: any[] = [];
  its.forEach((a) => E.lotsOf(a).forEach((x: any) => L.push(x)));
  const exR = L.filter((x) => {
    const b = E.exBand(x);
    return b && ['x', 'r', 'o'].includes(b[0]);
  }).length;
  const q = E.myQueue().length, pr = E.autoPR() as any[], prL = pr.filter((x) => x.late).length;
  const pl = (E.wfView() as any[]).filter((r) => r.type === 'plan' && r.st === 'wh').length;
  const hd = E.HOLDL.length ? E.holdItems().length : 0;
  const cs = new Set((E.campShort() as any[]).map((x) => x.ln.i)).size;
  const SV = E.store.cost ? E.stockVal() : null;
  const SO = SV ? SV.get(WHF) : null;
  const G = SO ? SO.st : {};
  const T: number = SO ? SO.T : 0;
  const exc: number = SO ? SO.exc : 0;
  const SL: number = SO ? E.svSlow(SO) : 0;
  const P = E.psScope() as any[];
  const cap = P.reduce((s, p) => s + p.cap, 0), act = P.reduce((s, p) => s + p.act, 0), ut = cap ? (act / cap) * 100 : 0;
  const full = P.filter((p) => (p.u || 0) >= th.warn).length;
  const DS = (E.dataSources() as any[]).filter((x) => !x.hide && !x.na);
  const stale = DS.filter((x) => x.stale).length;
  const whName = WHF ? E.whn(WHF) : 'all warehouses';

  const value: Tile[] = SO
    ? [
        { label: 'Stock value', value: M(T), sub: `${U(T)} · ${whName}`, go: 'vd:T' },
        { label: 'Healthy stock', value: `${T ? fmt(((G.ok || 0) / T) * 100) : 0}%`, sub: `${M(G.ok || 0)} ${U(G.ok || 0)}`, go: 'vd:ok' },
        { label: 'Tied-up capital', value: M(exc), sub: `${U(exc)} above max`, warn: !!exc, go: 'vd:exc' },
        {
          label: 'Stagnant stock value',
          value: M(SL),
          sub: `${U(SL)} · ${T ? fmt((SL / T) * 100, 1) : 0}% · spoilage ${M(SO.rs.spoil)} · idle ${E.SLOW_DAYS}+ d ${M(SO.rs.idle)} · expired ${M(SO.rs.exp)}`,
          warn: !!SL,
          go: 'vd:slow',
        },
      ]
    : [
        { label: 'Stock value', value: '—', sub: 'Upload the cost file to show values', go: 'set' },
        { label: 'Healthy stock', value: fmt(cnt((a) => !a.so && !a.ov && !a.isA)), sub: 'items within limits', go: 'stock:all' },
      ];
  const status: Tile[] = [
    { label: 'Stockout risk', value: fmt(so), sub: 'items', warn: !!so, go: 'stock:so' },
    { label: 'Overstock', value: fmt(ov), sub: 'items', go: 'stock:ov' },
    { label: 'Slow', value: fmt(sl), sub: 'items', go: 'stock:a' },
    { label: 'Expiry risk', value: fmt(exR), sub: 'lots expiring within 90 days', warn: !!exR, go: 'age:exp' },
    { label: 'Redistribution', value: fmt(red), sub: 'items between warehouses', go: 'stock:r' },
    { label: 'New items', value: fmt(nw), sub: `first ${th.nw} days`, go: 'camp:new' },
  ];
  const action: Tile[] = [{ label: 'Decisions awaiting you', value: fmt(q), sub: 'decisions & approvals', warn: !!q, go: 'decs:appr' }];
  if (role !== 'wh') action.push({ label: 'Automatic PRs', value: fmt(pr.length), sub: prL ? `${fmt(prL)} late — runs out before arrival` : 'awaiting Procurement', warn: !!prL, go: 'pr' });
  if (role !== 'pr') action.push({ label: 'Plans to approve', value: fmt(pl), sub: 'awaiting Warehouses', warn: !!pl, go: 'plan' });
  action.push({ label: 'Awaiting a decision', value: fmt(hd), sub: 'idle items', go: 'decs:hold' });
  action.push({ label: 'Campaigns & seasons', value: fmt((E.campAll() as any[]).filter((c) => E.campState(c) !== 'done').length), sub: cs ? `${fmt(cs)} items short` : 'live & upcoming', warn: !!cs, go: 'camp:ev' });
  action.push({ label: 'Warehouse utilization', value: `${fmt(ut)}%`, sub: full ? `${fmt(full)} near full` : `${fmt(cap - act)} free pallets`, warn: !!full, go: 'cap' });

  // Value by status (SVST): the bar and its legend.
  const bar = SO && T
    ? (E.SVST as any[]).filter(([k]) => G[k] > 0).map(([k, l, c]) => ({ k, label: en(l), short: en(l).replace(/ \(.*$/, ''), color: c, v: G[k] as number, pct: (G[k] / T) * 100, dark: !['out', 'hold', 'disc'].includes(k) }))
    : [];

  return { value, status, action, bar, SV, SO, T, stale, snap: E.SNAPD() as string, WHF };
});

// B2B sales (artifact salesHomeHTML).
const sales = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const S = E.salesModel();
  if (!S) return null;
  const lm = S.months[S.months.length - 1];
  const v = (m: string) => (m && S.MO[m] ? S.MO[m].net : 0);
  const ytd = (S.R as any[]).reduce((t, r) => t + r[4], 0);
  const fullM = (S.months as string[]).filter((m) => m !== S.partial);
  const avg = fullM.reduce((t, m) => t + v(m), 0) / (fullM.length || 1);
  const lf = fullM[fullM.length - 1], lf2 = fullM[fullM.length - 2];
  const g = lf2 ? E.slPct(v(lf), v(lf2)) : null;
  const topI = (Object.values(S.IT) as any[]).filter((o) => o.k !== '__adj').sort((a, b) => b.net - a.net)[0];
  const topC = (Object.values(S.CU) as any[]).sort((a, b) => b.net - a.net)[0];
  const SM = (x: number) => (Math.abs(x) >= 1e6 ? fmt(x / 1e6, 2) : fmt(x / 1e3, 0));
  const SU = (x: number) => (Math.abs(x) >= 1e6 ? 'M SAR' : 'k SAR');
  const t: (Tile & { slh: Record<string, string> })[] = [
    { label: 'Sales year to date', value: SM(ytd), sub: `${SU(ytd)} · to ${S.last}`, go: '', slh: { m: '' } },
    { label: `Sales ${E.slMonthName(lm)}`, value: SM(v(lm)), sub: SU(v(lm)) + (lm === S.partial ? ' · partial' : ''), go: '', slh: { m: lm } },
    { label: 'Monthly growth', value: g == null ? '—' : `${g >= 0 ? '+' : ''}${fmt(g, 1)}%`, sub: lf2 ? `${E.slMonthName(lf)} vs ${E.slMonthName(lf2)}` : '', warn: g != null && g < 0, go: '', slh: { m: lf } },
    { label: 'Monthly average', value: SM(avg), sub: SU(avg), go: '', slh: { m: '' } },
  ];
  if (topI) t.push({ label: 'Top item by value', value: SM(topI.net), sub: topI.n.length > 38 ? topI.n.slice(0, 37) + '…' : topI.n, go: '', slh: { i: topI.k } });
  if (topC) t.push({ label: 'Top customer', value: SM(topC.net), sub: topC.c, go: '', slh: { c: topC.c } });
  return t;
});

function go(g: string) {
  const E = engine.value;
  if (!E) return;
  if (g.startsWith('vd:')) return openVal(g.slice(3), E.WHF);
  const [k, v] = g.split(':');
  if (k === 'stock') Object.assign(E.PD, { card: v || 'all', seg: null, sort: null });
  else if (k === 'decs') E.DCV.tab = v;
  else if (k === 'camp') E.CPV.tab = v;
  else if (k === 'age') E.AGV.tab = v;
  router.push(`/d/inventory/${ROUTE[k] ?? k}`);
}
function goSales(o: Record<string, string>) {
  const E = engine.value;
  if (!E) return;
  Object.assign(E.SLV, { m: '', c: '', i: '' }, o);
  router.push('/d/inventory/sales');
}
function setWh(w: string) {
  engine.value!.WHF = w;
  version.value++;
  window.scrollTo(0, 0);
}

// ---------- stock value by warehouse / warehouse detail (artifact whValHTML) ----------
const wv = computed(() => {
  version.value;
  const E = engine.value;
  const h = H.value;
  if (!E || !h || !h.SV || !h.T) return null;
  const V = h.SV;
  const A = V.A;
  const pct = (x: number, t: number) => (t ? (x / t) * 100 : 0);
  const ncI = [...V.get(h.WHF).ncI] as string[];
  const base = { date: V.date as string, ncI };
  if (!h.WHF) {
    const list = (Object.values(V.W) as any[]).sort((x, y) => y.T - x.T).map((o) => ({
      w: o.w, name: E.whn(o.w), nc: o.nc, T: o.T, share: pct(o.T, A.T), main: o.sub.main || 0, spoil: (o.sub.def || 0) + (o.sub.exp || 0), stg: o.sub.stg || 0, slow: E.svSlow(o), slowPct: pct(E.svSlow(o), o.T), n: o.n,
    }));
    const tot = { T: A.T, main: A.sub.main || 0, spoil: (A.sub.def || 0) + (A.sub.exp || 0), stg: A.sub.stg || 0, slow: E.svSlow(A), slowPct: pct(E.svSlow(A), A.T), n: A.n };
    return { ...base, all: true as const, list, tot };
  }
  const o = V.get(h.WHF);
  const slow = E.svSlow(o);
  const block = (defs: [string, string, string][], obj: Record<string, number>) => {
    const tot = defs.reduce((s, d) => s + (obj[d[0]] || 0), 0);
    return defs.filter((d) => obj[d[0]] > 0).map(([k, l, c]) => ({ k, label: l, color: c, v: obj[k], pct: pct(obj[k], tot) }));
  };
  const byType = block(
    [['main', en(E.SVSUB[0][1]), E.SVSUB[0][2]], ['spoil', 'Spoilage (damaged / expired)', '#C9756D'], ['stg', en(E.SVSUB[4][1]), E.SVSUB[4][2]]],
    { main: o.sub.main || 0, spoil: (o.sub.def || 0) + (o.sub.exp || 0), stg: o.sub.stg || 0 },
  );
  const byStatus = block((E.SVST as any[]).map(([k, l, c]) => [k, en(l), c] as [string, string, string]), o.st);
  const reasons = ['spoil', 'idle', 'exp'].map((rk) => ({ k: rk, label: en(E.SVR[rk]), v: o.rs[rk] as number, pct: pct(o.rs[rk], slow) }));
  const subs = (Object.entries(o.subs) as [string, any][]).sort((x, y) => y[1].v - x[1].v).map(([sb, x]) => ({
    sb: sb === '—' ? 'No subinventory' : sb,
    type: en(((E.SVSUB as any[]).find((d) => d[0] === x.cl) || [0, [x.cl, x.cl]])[1]),
    v: x.v as number,
    vd: x.cl === 'def' || x.cl === 'exp' ? 'spoil' : x.cl === 'stg' ? 'stg' : 'main',
  }));
  const cats = (Object.entries(o.cat) as [string, number][]).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ k, label: E.catN(k), v, pct: pct(v, o.T) }));
  const top = (o.rows as any[]).filter((r) => r.v != null).sort((x, y) => y.v - x.v).slice(0, 15);
  return { ...base, all: false as const, name: E.whn(h.WHF), o, slow, share: pct(o.T, A.T), slowPct: pct(slow, o.T), byType, byStatus, reasons, subs, cats, top };
});

const downloading = ref(false);
async function downloadValue(w: string) {
  const E = engine.value;
  const V = E?.stockVal();
  if (!E || !V) return;
  downloading.value = true;
  try {
    const st = (k: string) => {
      const d = (E.SVST as any[]).find((x) => x[0] === k);
      return d ? en(d[1]) : k;
    };
    const rows = (V.rows(w) as any[]).map((r) => ({ ...r, val: r.v == null ? null : Math.round(r.v * 100) / 100, sv: r.v == null ? null : Math.round(r.slowV * 100) / 100 })).sort((x, y) => (+y.val || 0) - (+x.val || 0));
    await exportWorkbook(`stock_value_${w ? w.replace(/\s+/g, '_') : 'all'}_${V.date}`, `Stock value · ${w ? E.whn(w) : 'all warehouses'} · ${V.date}`, [
      {
        name: 'Stock value',
        rows,
        columns: [
          { header: 'Warehouse', value: (r: any) => r.w },
          { header: 'Item', value: (r: any) => r.i },
          { header: 'Description', value: (r: any) => r.n, width: 40 },
          { header: 'UOM', value: (r: any) => r.u },
          { header: 'Qty', value: (r: any) => r.q },
          { header: 'Cost', value: (r: any) => r.c ?? null },
          { header: 'Value', value: (r: any) => r.val },
          { header: 'Stagnant qty', value: (r: any) => r.slowQ || 0 },
          { header: 'Stagnant value', value: (r: any) => r.sv },
          { header: 'Stagnant reason', value: (r: any) => (r.rs as any[]).map((x) => en(E.SVR[x.k])).join(' + ') },
          { header: 'Status', value: (r: any) => st(r.s) },
          { header: 'Idle days', value: (r: any) => r.idle ?? null },
          { header: 'Last issue', value: (r: any) => r.li || '' },
          { header: 'Last receipt', value: (r: any) => r.lr || '' },
          { header: 'Last Oracle transaction', value: (r: any) => r.lt || '' },
        ],
      },
    ]);
  } finally {
    downloading.value = false;
  }
}

// ---------- value detail (artifact openVal) ----------
const vd = ref<{ k: string; w: string } | null>(null);
const vdLim = ref(150);
function openVal(k: string, w: string) {
  vdLim.value = 150;
  vd.value = { k, w: w || '' };
}
const vdData = computed(() => {
  version.value;
  const E = engine.value;
  const s = vd.value;
  if (!E || !s) return null;
  const V = E.stockVal();
  if (!V) return null;
  const { k, w } = s;
  const O = V.get(w);
  const X = E.vdRows(V, k, w) as { r: any; v: number }[];
  const tot = X.reduce((t, x) => t + x.v, 0);
  const title = en(E.VDK[k] || ((E.SVST as any[]).find((d) => d[0] === k) || [0, [k, k]])[1]);
  const byW = !w
    ? (Object.values(V.W) as any[]).map((o) => [o.w, (E.vdRows(V, k, o.w) as any[]).reduce((t, x) => t + x.v, 0)] as [string, number]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map(([ww, v]) => ({ name: E.whn(ww), v, pct: tot ? (v / tot) * 100 : 0 }))
    : [];
  const byR = k === 'slow' ? ['spoil', 'idle', 'exp'].map((rk) => ({ label: en(E.SVR[rk]), v: O.rs[rk] as number, pct: tot ? (O.rs[rk] / tot) * 100 : 0 })) : [];
  return {
    title: `${title} — ${w ? E.whn(w) : 'all warehouses'}`,
    date: V.date as string,
    tot,
    pct: O.T ? (tot / O.T) * 100 : 0,
    items: new Set(X.map((x) => x.r.i)).size,
    X,
    rows: X.slice(0, vdLim.value).map(({ r, v }) => ({ r, v, qty: v / r.c, wh: E.whn(r.w), why: strip(E.vdWhy(r, k)) })),
    def: strip(E.vdDef(k)),
    byW,
    byR,
    ncI: [...O.ncI] as string[],
  };
});
async function downloadVd() {
  const E = engine.value;
  const d = vdData.value;
  const s = vd.value;
  if (!E || !d || !s) return;
  await exportWorkbook(`value_${s.k}_${s.w ? s.w.replace(/\s+/g, '_') : 'all'}_${d.date}`, d.title, [
    {
      name: 'Value detail',
      rows: d.X,
      columns: [
        { header: 'Warehouse', value: (x: any) => x.r.w },
        { header: 'Item', value: (x: any) => x.r.i },
        { header: 'Description', value: (x: any) => x.r.n, width: 40 },
        { header: 'UOM', value: (x: any) => x.r.u },
        { header: 'Qty', value: (x: any) => Math.round((x.v / x.r.c) * 100) / 100 },
        { header: 'Cost', value: (x: any) => x.r.c },
        { header: 'Value', value: (x: any) => Math.round(x.v * 100) / 100 },
        { header: 'Reason', value: (x: any) => strip(E.vdWhy(x.r, s.k)), width: 60 },
      ],
    },
  ]);
}
function vdItem(i: string) {
  vd.value = null;
  openItem(i);
}
</script>

<template>
  <template v-if="H">
    <!-- Value -->
    <section class="mb-8">
      <h2 class="mb-3 text-[17px] font-semibold">Value</h2>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button v-for="t in H.value" :key="t.label" class="card card-pad flex min-h-[112px] flex-col text-left transition-colors hover:bg-raised/50" @click="go(t.go)">
          <span class="text-[13px] text-ink-2">{{ t.label }}</span>
          <span class="mt-2 text-[28px] leading-none font-medium tabular-nums" :class="t.warn ? 'text-bad' : ''">{{ t.value }}</span>
          <span class="mt-auto pt-2 text-[12px] text-ink-3">{{ t.sub }}</span>
        </button>
      </div>

      <div v-if="H.bar.length" class="card card-pad mt-3">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">Stock health by value</h3>
          <span class="text-[13px] text-ink-3">Select any part for the items and reasons</span>
        </div>
        <div class="flex h-10 w-full overflow-hidden rounded-lg">
          <button
            v-for="b in H.bar"
            :key="b.k"
            class="h-full min-w-[3px] truncate px-2 text-left text-[12px] font-medium transition-opacity hover:opacity-85"
            :style="{ width: b.pct + '%', background: b.color, color: b.dark ? '#fff' : '#1d1b17' }"
            :title="`${b.label}: ${fmt(Math.round(b.v))} SAR`"
            @click="openVal(b.k, H.WHF)"
          >
            <template v-if="b.pct >= 8">{{ b.short }} {{ fmt(b.pct) }}%</template>
          </button>
        </div>
        <div class="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
          <button v-for="b in H.bar" :key="b.k" class="flex items-baseline gap-2 text-left text-[13px] text-ink-2 hover:text-ink" @click="openVal(b.k, H.WHF)">
            <i class="inline-block h-2.5 w-2.5 shrink-0 rounded-full" :style="{ background: b.color }" /><span>{{ b.label }}: <span class="font-medium text-ink tabular-nums">{{ M(b.v) }}</span> {{ U(b.v) }}</span>
          </button>
        </div>
      </div>

      <!-- Stock value by warehouse -->
      <div v-if="wv && wv.all" id="svd" class="card card-pad mt-3">
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">Stock value by warehouse</h3>
          <span class="text-[13px] text-ink-3">Select a warehouse for its detail, or any figure for its reasons</span>
        </div>
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr><th>Warehouse</th><th class="num">Value (SAR)</th><th class="num">Share</th><th class="num">Usable</th><th class="num">Spoilage</th><th class="num">Stage</th><th class="num">Stagnant</th><th class="num">Items</th></tr>
            </thead>
            <tbody>
              <tr v-for="o in wv.list" :key="o.w">
                <td>
                  <button class="font-medium hover:text-good" @click="setWh(o.w)">{{ o.name }}</button>
                  <div v-if="o.nc" class="text-xs text-ink-3">{{ fmt(o.nc) }} without cost</div>
                </td>
                <td class="num"><button class="font-medium underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('T', o.w)">{{ fmt(o.T) }}</button></td>
                <td class="num whitespace-nowrap">
                  <span class="mr-2 inline-block h-1.5 w-14 overflow-hidden rounded-full bg-raised align-middle"><span class="block h-full bg-tan" :style="{ width: o.share + '%' }" /></span>{{ fmt(o.share, 1) }}%
                </td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('main', o.w)">{{ fmt(o.main) }}</button></td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('spoil', o.w)">{{ fmt(o.spoil) }}</button></td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('stg', o.w)">{{ fmt(o.stg) }}</button></td>
                <td class="num whitespace-nowrap"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('slow', o.w)">{{ fmt(o.slow) }}</button> <span class="text-ink-3">{{ fmt(o.slowPct) }}%</span></td>
                <td class="num">{{ fmt(o.n) }}</td>
              </tr>
              <tr class="font-medium">
                <td>Total</td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('T', '')">{{ fmt(wv.tot.T) }}</button></td>
                <td class="num">100%</td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('main', '')">{{ fmt(wv.tot.main) }}</button></td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('spoil', '')">{{ fmt(wv.tot.spoil) }}</button></td>
                <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('stg', '')">{{ fmt(wv.tot.stg) }}</button></td>
                <td class="num whitespace-nowrap"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal('slow', '')">{{ fmt(wv.tot.slow) }}</button> <span class="text-ink-3">{{ fmt(wv.tot.slowPct) }}%</span></td>
                <td class="num">{{ fmt(wv.tot.n) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-3 text-[13px] text-ink-3">
          Source: Oracle on-hand report of {{ wv.date }} (all subinventories) × item cost from the cost file.
          <template v-if="wv.ncI.length"> {{ fmt(wv.ncI.length) }} stocked items have no cost and are not valued: {{ wv.ncI.join(', ') }}</template>
        </p>
        <button class="btn btn-quiet btn-sm mt-3 gap-2" :disabled="downloading" @click="downloadValue('')"><Download :size="14" :stroke-width="1.5" />Download detail</button>
      </div>

      <!-- One warehouse's stock value detail -->
      <div v-else-if="wv && !wv.all" id="svd" class="card card-pad mt-3">
        <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="font-semibold">Stock value detail — {{ wv.name }}</h3>
          <button class="text-[13px] text-good hover:text-ink" @click="setWh('')">All warehouses</button>
        </div>
        <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          <button class="rounded-lg bg-raised/60 p-3 text-left hover:bg-raised" @click="openVal('T', H.WHF)"><div class="text-lg font-medium tabular-nums">{{ fmt(wv.o.T) }}</div><div class="text-xs text-ink-2">Value (SAR)</div></button>
          <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(wv.share, 1) }}%</div><div class="text-xs text-ink-2">of the company total</div></div>
          <button class="rounded-lg bg-raised/60 p-3 text-left hover:bg-raised" @click="openVal('slow', H.WHF)"><div class="text-lg font-medium tabular-nums">{{ fmt(wv.slow) }}</div><div class="text-xs text-ink-2">Stagnant · {{ fmt(wv.slowPct, 1) }}%</div></button>
          <button class="rounded-lg bg-raised/60 p-3 text-left hover:bg-raised" @click="openVal('exc', H.WHF)"><div class="text-lg font-medium tabular-nums">{{ fmt(wv.o.exc) }}</div><div class="text-xs text-ink-2">Tied-up above max</div></button>
          <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(wv.o.n) }}</div><div class="text-xs text-ink-2">stocked items<template v-if="wv.o.nc"> · {{ fmt(wv.o.nc) }} without cost</template></div></div>
        </div>
        <div class="grid gap-6 lg:grid-cols-2">
          <div v-for="blk in [{ t: 'By location type', rows: wv.byType }, { t: 'By status', rows: wv.byStatus }]" :key="blk.t">
            <h4 class="mb-2 text-sm font-medium">{{ blk.t }}</h4>
            <button v-for="b in blk.rows" :key="b.k" class="grid w-full grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 py-1 text-left text-[13px] hover:text-good" @click="openVal(b.k, H.WHF)">
              <span class="truncate">{{ b.label }}</span>
              <span class="h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full" :style="{ width: b.pct + '%', background: b.color }" /></span>
              <span class="tabular-nums">{{ fmt(b.v) }} · {{ fmt(b.pct, 1) }}%</span>
            </button>
          </div>
          <div>
            <h4 class="mb-2 text-sm font-medium">Stagnant by reason</h4>
            <button v-for="b in wv.reasons" :key="b.k" class="grid w-full grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 py-1 text-left text-[13px] hover:text-good" @click="openVal('slow', H.WHF)">
              <span class="truncate">{{ b.label }}</span>
              <span class="h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full bg-ink-3" :style="{ width: b.pct + '%' }" /></span>
              <span class="tabular-nums">{{ fmt(b.v) }}</span>
            </button>
            <h4 class="mt-5 mb-2 text-sm font-medium">By subinventory</h4>
            <div class="overflow-x-auto">
              <table class="table">
                <thead><tr><th>Subinventory</th><th>Type</th><th class="num">Value (SAR)</th></tr></thead>
                <tbody>
                  <tr v-for="s in wv.subs" :key="s.sb">
                    <td class="code">{{ s.sb }}</td>
                    <td class="text-ink-2">{{ s.type }}</td>
                    <td class="num"><button class="underline decoration-dotted underline-offset-4 hover:text-good" @click="openVal(s.vd, H.WHF)">{{ fmt(s.v) }}</button></td>
                  </tr>
                  <tr class="font-medium"><td colspan="2">Total</td><td class="num">{{ fmt(wv.o.T) }}</td></tr>
                </tbody>
              </table>
            </div>
            <h4 class="mt-5 mb-2 text-sm font-medium">By category</h4>
            <div v-for="c in wv.cats" :key="c.k" class="grid grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 py-1 text-[13px]">
              <span class="truncate">{{ c.label }}</span>
              <span class="h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full bg-tan" :style="{ width: c.pct + '%' }" /></span>
              <span class="tabular-nums">{{ fmt(c.v) }}</span>
            </div>
          </div>
          <div class="min-w-0">
            <h4 class="mb-2 text-sm font-medium">Top 15 items by value</h4>
            <div class="overflow-x-auto">
              <table class="table">
                <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Value</th></tr></thead>
                <tbody>
                  <tr v-for="r in wv.top" :key="r.i" class="cursor-pointer hover:bg-raised/60" @click="openItem(r.i)">
                    <td class="py-2">
                      <div class="font-medium">{{ r.n }}</div>
                      <div class="code">{{ r.i }}</div>
                      <div v-if="r.slowQ > 0" class="text-xs text-ink-3">Stagnant: {{ fmt(r.slowQ) }} {{ r.u }}</div>
                    </td>
                    <td class="num whitespace-nowrap">{{ fmt(r.q) }} {{ r.u }}</td>
                    <td class="num">{{ fmt(r.c, 2) }}</td>
                    <td class="num font-medium">{{ fmt(r.v) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p class="mt-4 text-[13px] text-ink-3">
          Source: Oracle on-hand report of {{ wv.date }} (all subinventories) × item cost from the cost file.
          <template v-if="wv.ncI.length"> {{ fmt(wv.ncI.length) }} stocked items have no cost and are not valued: {{ wv.ncI.join(', ') }}</template>
        </p>
        <button class="btn btn-quiet btn-sm mt-3 gap-2" :disabled="downloading" @click="downloadValue(H.WHF)"><Download :size="14" :stroke-width="1.5" />Download all warehouse items</button>
      </div>
    </section>

    <!-- Item status -->
    <section class="mb-8">
      <h2 class="mb-3 text-[17px] font-semibold">Item status</h2>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <button v-for="t in H.status" :key="t.label" class="card card-pad flex min-h-[104px] flex-col text-left transition-colors hover:bg-raised/50" @click="go(t.go)">
          <span class="text-[13px] text-ink-2">{{ t.label }}</span>
          <span class="mt-2 text-[26px] leading-none font-medium tabular-nums" :class="t.warn ? 'text-bad' : ''">{{ t.value }}</span>
          <span class="mt-auto pt-2 text-[12px] text-ink-3">{{ t.sub }}</span>
        </button>
      </div>
    </section>

    <!-- Needs action -->
    <section class="mb-8">
      <h2 class="mb-3 text-[17px] font-semibold">Needs action</h2>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <button v-for="t in H.action" :key="t.label" class="card card-pad flex min-h-[104px] flex-col text-left transition-colors hover:bg-raised/50" @click="go(t.go)">
          <span class="text-[13px] text-ink-2">{{ t.label }}</span>
          <span class="mt-2 text-[26px] leading-none font-medium tabular-nums" :class="t.warn ? 'text-bad' : ''">{{ t.value }}</span>
          <span class="mt-auto pt-2 text-[12px] text-ink-3">{{ t.sub }}</span>
        </button>
      </div>
    </section>

    <!-- B2B sales -->
    <section v-if="sales" class="mb-8">
      <h2 class="mb-3 text-[17px] font-semibold">B2B sales</h2>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <button v-for="t in sales" :key="t.label" class="card card-pad flex min-h-[104px] min-w-0 flex-col text-left transition-colors hover:bg-raised/50" @click="goSales(t.slh)">
          <span class="text-[13px] text-ink-2">{{ t.label }}</span>
          <span class="mt-2 text-[26px] leading-none font-medium tabular-nums" :class="t.warn ? 'text-bad' : ''">{{ t.value }}</span>
          <span class="mt-auto line-clamp-2 pt-2 text-[12px] text-ink-3" :title="t.sub">{{ t.sub }}</span>
        </button>
      </div>
    </section>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-[13px] text-ink-2">
        Latest data: <span class="font-medium text-ink">{{ fmtDate(H.snap) }}</span>
        <template v-if="H.stale"> · <span class="text-bad">{{ fmt(H.stale) }} files need updating</span></template>
      </p>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-quiet btn-sm" @click="go('fin')">Stock analysis (ABC, top 20, monthly stock)</button>
        <button class="btn btn-quiet btn-sm" @click="go('act')">Action plan</button>
      </div>
    </div>
  </template>

  <Modal v-if="vdData" :title="vdData.title" wide @close="vd = null">
    <p class="mb-4 text-[13px] text-ink-3">Oracle on-hand of {{ vdData.date }} × cost file</p>
    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(vdData.tot) }}</div><div class="text-xs text-ink-2">SAR</div></div>
      <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(vdData.pct, 1) }}%</div><div class="text-xs text-ink-2">of stock value</div></div>
      <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(vdData.items) }}</div><div class="text-xs text-ink-2">items</div></div>
      <div class="rounded-lg bg-raised/60 p-3"><div class="text-lg font-medium tabular-nums">{{ fmt(vdData.X.length) }}</div><div class="text-xs text-ink-2">lines (item × warehouse)</div></div>
    </div>
    <p class="mb-4 text-[13px] text-ink-2"><span class="font-medium text-ink">How it is calculated:</span> {{ vdData.def }}</p>
    <div v-if="vdData.byR.length" class="mb-4">
      <h4 class="mb-2 text-sm font-medium">By reason</h4>
      <div v-for="b in vdData.byR" :key="b.label" class="grid grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 py-1 text-[13px]">
        <span>{{ b.label }}</span>
        <span class="h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full bg-ink-3" :style="{ width: b.pct + '%' }" /></span>
        <span class="tabular-nums">{{ fmt(b.v) }} · {{ fmt(b.pct, 1) }}%</span>
      </div>
    </div>
    <div v-if="vdData.byW.length" class="mb-4">
      <h4 class="mb-2 text-sm font-medium">By warehouse</h4>
      <div v-for="b in vdData.byW" :key="b.name" class="grid grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 py-1 text-[13px]">
        <span>{{ b.name }}</span>
        <span class="h-1.5 overflow-hidden rounded-full bg-raised"><span class="block h-full bg-tan" :style="{ width: b.pct + '%' }" /></span>
        <span class="tabular-nums">{{ fmt(b.v) }}</span>
      </div>
    </div>
    <h4 class="mb-2 text-sm font-medium">Items and reasons</h4>
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr><th>Item</th><th v-if="!vd?.w">Warehouse</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Value (SAR)</th><th>Reason and figures</th></tr>
        </thead>
        <tbody>
          <tr v-for="(x, j) in vdData.rows" :key="j">
            <td class="py-2"><button class="text-left font-medium hover:text-good" @click="vdItem(x.r.i)">{{ x.r.n }}</button><div class="code">{{ x.r.i }}</div></td>
            <td v-if="!vd?.w" class="whitespace-nowrap">{{ x.wh }}</td>
            <td class="num whitespace-nowrap">{{ fmt(x.qty, x.qty % 1 ? 2 : 0) }} {{ x.r.u }}</td>
            <td class="num">{{ fmt(x.r.c, 2) }}</td>
            <td class="num font-medium">{{ fmt(x.v) }}</td>
            <td class="min-w-[240px] text-[13px] text-ink-2">{{ x.why }}</td>
          </tr>
          <tr v-if="!vdData.rows.length"><td colspan="6" class="py-6 text-center text-ink-3">No value</td></tr>
          <tr class="font-medium"><td :colspan="vd?.w ? 3 : 4">Total</td><td class="num">{{ fmt(vdData.tot) }}</td><td /></tr>
        </tbody>
      </table>
    </div>
    <div v-if="vdData.X.length > vdLim" class="mt-3 text-center">
      <button class="btn btn-quiet btn-sm" @click="vdLim += 300">Show more ({{ fmt(vdData.X.length - vdLim) }})</button>
    </div>
    <button class="btn btn-quiet btn-sm mt-3 gap-2" @click="downloadVd"><Download :size="14" :stroke-width="1.5" />Download detail</button>
    <p v-if="vdData.ncI.length" class="mt-3 text-[13px] text-ink-3">Stocked items with no cost (not valued): {{ vdData.ncI.join(', ') }}</p>
  </Modal>
</template>
