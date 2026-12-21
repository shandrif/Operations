<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Download, Search, X } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';
import StatusTags from './StatusTags.vue';

// The artifact's Aging & expiry tab (renderAge): stock age by receipt (computeAging / ageLine, a.ag and l.ag) and
// lots by expiry (lotsOf, exBand, FRB). Filters and sorts mirror the artifact's AGV. The tab itself saves nothing:
// adding or deleting a lot and changing an item's food class happen on the item card (ageHTML).
const { engine, version } = useEngine();

const tab = ref<'age' | 'exp'>((engine.value as any)?.AGV.tab ?? 'age');
const q = ref('');
const cat = ref('');
const whPick = ref('');
const shown = ref(150);
// Aging
const bk = ref<number | null>(null);
const flt = ref<'' | 'o90' | 'o180' | 'old'>('');
const asort = ref('avg');
const adir = ref(-1);
// Freshness
const band = ref<string | null>(null);
const mon = ref<string | null>(null);
const fr = ref('');
const src = ref('');
const loss = ref(false);
const esort = ref('dl');
const edir = ref(1);
watch([tab, q, cat, whPick, bk, flt, band, mon, fr, src, loss], () => (shown.value = 150));

// Artifact colours (AGC, EXB) in HM tones, safe to high risk.
const AGC = ['#2B8A74', '#84C6B2', '#D4B38B', '#B98A52', '#C2564A', '#9E3B31', '#6B231C'];
const EXC: Record<string, string> = { x: '#6B231C', r: '#C2564A', o: '#B98A52', y: '#D4B38B', m: '#E3D3BC', s: '#84C6B2' };
const EXBADGE: Record<string, string> = { x: 'badge-bad', r: 'badge-bad', o: 'badge-tan', y: 'badge-tan', m: '', s: 'badge-good' };
const FLT_LABEL = { o90: 'Half stock over 90 days', o180: 'Stock over 180 days', old: 'Stock before 2026' };
const AGE_COLS = [['n', 'Item', 0], ['st', 'Stock', 1], ['avg', 'Avg age (d)', 1]] as const;
const LOT_COLS = [['n', 'Item', 0], ['w', 'Warehouse', 0], ['', 'Lot', 0], ['dl', 'Expiry / days', 1], ['fr', 'Freshness', 1], ['q', 'Qty', 1], ['', 'Expected use', 1], ['risk', 'Left at expiry', 1], ['loss', 'Value', 1], ['', 'Band', 0], ['', 'Source', 0]] as const;

const E0 = computed(() => {
  version.value;
  return engine.value;
});
// The artifact follows the top-bar warehouse when one is picked; otherwise its own filter.
const whEff = computed(() => (E0.value?.WHF as string) || whPick.value);
const opts = computed(() => {
  const E = E0.value;
  if (!E) return { cats: [] as string[], whs: [] as string[] };
  return {
    cats: [...new Set(E.scopeItems().map((a: any) => a.cat).filter(Boolean))].sort() as string[],
    whs: [...new Set(E.LINES.map((l: any) => l.w))].sort() as string[],
  };
});
const mq = (a: any) => {
  const s = q.value.trim().toLowerCase();
  return !s || (a.n || '').toLowerCase().includes(s) || a.i.toLowerCase().includes(s);
};

// ---------- aging ----------
const ageOf = (a: any) => (whEff.value ? (a.lines.find((l: any) => l.w === whEff.value)?.ag ?? null) : a.ag);
const stOfW = (a: any) => (whEff.value ? +(a.lines.find((l: any) => l.w === whEff.value)?.st ?? 0) || 0 : +a.st || 0);
const AF = {
  o90: (a: any) => ageOf(a).o90 >= 0.5,
  o180: (a: any) => {
    const g = ageOf(a);
    return (g.o180 != null ? g.o180 : (g.b.slice(4).reduce((s: number, v: number) => s + v, 0) + g.old) / Math.max(1, stOfW(a))) > 0;
  },
  old: (a: any) => ageOf(a).old > 0,
};
const aging = computed(() => {
  const E = E0.value;
  if (!E || tab.value !== 'age') return null;
  const AGB = E.AGB as any[];
  const bucketOf = (x: any) => (x.ag && x.ag.avg != null ? (x.ag.old > 0 && x.ag.old >= (+x.st || 0) * 0.5 ? 6 : Math.max(0, AGB.findIndex((b) => x.ag.avg >= b[0] && x.ag.avg <= b[1]))) : 0);
  const bOf = (a: any) => bucketOf({ ag: ageOf(a), st: stOfW(a) });
  const base = E.scopeItems().filter((a: any) => stOfW(a) > 0 && mq(a) && (!cat.value || a.cat === cat.value) && ageOf(a));
  const R = base.filter((a: any) => (bk.value == null || bOf(a) === bk.value) && (!flt.value || AF[flt.value](a)));
  const cnt: number[] = new Array(7).fill(0);
  base.filter((a: any) => !flt.value || AF[flt.value](a)).forEach((a: any) => cnt[bOf(a)]++);
  const key = ({ avg: (a: any) => ageOf(a).avg || 0, o90: (a: any) => ageOf(a).o90 || 0, st: stOfW, n: (a: any) => a.n || '', old: (a: any) => ageOf(a).old || 0 } as Record<string, (a: any) => any>)[asort.value] || (() => 0);
  R.sort((x: any, y: any) => {
    const A = key(x), B = key(y);
    return (typeof A === 'string' ? A.localeCompare(B) : A - B) * adir.value;
  });
  const ages = base.map((a: any) => ageOf(a).avg).filter((x: any) => x != null).sort((x: number, y: number) => x - y);
  return {
    R,
    cnt,
    max: Math.max(1, ...cnt),
    labels: AGB.map((b) => en(b[2])).concat([en(E.AG_OLD)]) as string[],
    med: ages.length ? (ages[Math.floor(ages.length / 2)] as number) : null,
    n90: base.filter(AF.o90).length as number,
    n180: base.filter(AF.o180).length as number,
    nold: base.filter(AF.old).length as number,
  };
});
const kpis = computed(() =>
  aging.value
    ? [
        { f: '' as const, l: 'Median stock age', v: aging.value.med, s: 'days · click to show all', warn: false },
        { f: 'o90' as const, l: 'Half stock over 90 days', v: aging.value.n90, s: 'items · click to filter', warn: false },
        { f: 'o180' as const, l: 'Stock over 180 days', v: aging.value.n180, s: 'items · click to filter', warn: true },
        { f: 'old' as const, l: 'No 2026 receipt', v: aging.value.nold, s: 'items · click to filter', warn: false },
      ]
    : [],
);
function sortAge(k: string) {
  if (asort.value === k) adir.value *= -1;
  else {
    asort.value = k;
    adir.value = k === 'n' ? 1 : -1;
  }
}

// ---------- freshness ----------
const fresh = computed(() => {
  const E = E0.value;
  if (!E || tab.value !== 'exp') return null;
  const EXB = E.EXB as any[];
  const FRB = E.FRB as any[];
  const all: any[] = [];
  E.scopeItems().forEach((a: any) => {
    if (!mq(a) || (cat.value && a.cat !== cat.value)) return;
    E.lotsOf(a).forEach((x: any) => {
      if (whEff.value && x.w !== whEff.value) return;
      all.push(Object.assign({ a }, x));
    });
  });
  const months: string[] = [];
  const m0 = E.SNAPD().slice(0, 7);
  for (let k = 0; k < 12; k++) {
    const d = new Date(m0 + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + k);
    months.push(d.toISOString().slice(0, 7));
  }
  const monOf = (x: any) => (x.dl < 0 ? 'exp' : x.exp.slice(0, 7));
  const frb = FRB.find((f) => f[0] === fr.value);
  const pre = all.filter((x) => (!frb || frb[2](x)) && (!loss.value || x.risk > 0) && (!src.value || x.src === src.value));
  const R = pre.filter((x) => (!band.value || E.exBand(x)[0] === band.value) && (!mon.value || monOf(x) === mon.value));
  const ek = ({ dl: (x: any) => x.dl, fr: (x: any) => (x.fr == null ? 9 : x.fr), q: (x: any) => x.q, risk: (x: any) => x.risk, loss: (x: any) => x.loss || 0, n: (x: any) => x.a.n || '', w: (x: any) => E.whn(x.w) } as Record<string, (x: any) => any>)[esort.value] || ((x: any) => x.dl);
  R.sort((x, y) => {
    const A = ek(x), B = ek(y);
    return (typeof A === 'string' ? A.localeCompare(B) : A - B) * edir.value;
  });
  const hasC = !!E.store.cost;
  const frk = pre.filter((x) => x.fr != null);
  const bands = EXB.map((b) => {
    const L = pre.filter((x) => E.exBand(x) === b);
    return { key: b[0] as string, label: en(b[1]), n: L.length, nLoss: L.filter((x) => x.risk > 0).length };
  });
  // Expiring over 12 months: value used before expiry and potential loss (SAR when costs are loaded, else lots).
  const keys = ['exp'].concat(months);
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const used: number[] = new Array(13).fill(0), lost: number[] = new Array(13).fill(0);
  pre.forEach((x) => {
    const k = keys.indexOf(monOf(x));
    if (k < 0) return;
    const c = E.costOf(x.a.i);
    if (hasC && c) {
      used[k] += (x.q - x.risk) * c;
      lost[k] += x.risk * c;
    } else if (!hasC) {
      if (x.risk > 0) lost[k]++;
      else used[k]++;
    }
  });
  return {
    all,
    R,
    hasC,
    bands,
    monthBars: keys.map((k, j) => ({ key: k, label: j === 0 ? 'Expired' : MN[+k.slice(5) - 1] + ' ' + k.slice(2, 4), used: used[j], lost: lost[j] })),
    mmax: Math.max(1, ...used.map((v, k) => v + lost[k])),
    avgFr: frk.length ? (frk.reduce((s, x) => s + x.fr, 0) / frk.length) * 100 : null,
    nFr: frk.length,
    nLoss: pre.filter((x) => x.risk > 0).length,
    lossSum: pre.reduce((s, x) => s + (x.loss || 0), 0),
    lossV: R.reduce((s, x) => s + (x.loss || 0), 0),
    nF0: pre.filter(FRB[3][2]).length,
    food: E.scopeItems().filter(E.isFood).length as number,
    dated: new Set(all.map((x) => x.a.i)).size,
    FRB: FRB.map((f) => ({ key: f[0] as string, label: en(f[1]) })),
    SRCN: Object.entries(E.SRCN as Record<string, any>).map(([k, v]) => ({ key: k, label: en(v) })),
  };
});
const bandKey = (x: any) => engine.value!.exBand(x)[0] as string;
function sortExp(k: string) {
  if (esort.value === k) edir.value *= -1;
  else {
    esort.value = k;
    edir.value = k === 'dl' || k === 'fr' || k === 'n' || k === 'w' ? 1 : -1;
  }
}

// ---------- downloads (the artifact's Excel files) ----------
const r0 = (v: number) => Math.round(v);
async function downloadAge() {
  const E = engine.value!;
  const R = aging.value!.R;
  const AGB = E.AGB as any[];
  const whName = whEff.value ? E.whn(whEff.value) : 'All warehouses';
  const perWh: any[] = [];
  R.forEach((a: any) =>
    a.lines.forEach((l: any) => {
      if (!l.ag || (+l.st || 0) <= 0 || (whEff.value && l.w !== whEff.value)) return;
      perWh.push({ a, l });
    }),
  );
  await exportWorkbook('Item aging', `Stock on ${E.SNAPD()} · ${whName}`, [
    {
      name: 'Item aging',
      columns: [
        { header: 'Code', value: (a: any) => a.i },
        { header: 'Item', value: (a: any) => a.n },
        { header: 'Unit', value: (a: any) => a.u },
        { header: 'Category', value: (a: any) => a.cat },
        { header: 'Warehouse', value: () => whName },
        { header: 'Stock', value: (a: any) => stOfW(a) },
        { header: 'Avg age (d)', value: (a: any) => (ageOf(a).avg == null ? '' : r0(ageOf(a).avg)) },
        ...AGB.map((b, k) => ({ header: en(b[2]), value: (a: any) => r0(ageOf(a).b[k]) })),
        { header: en(E.AG_OLD), value: (a: any) => r0(ageOf(a).old) },
        { header: 'Over 90 days %', value: (a: any) => r0(ageOf(a).o90 * 100) },
        { header: 'Oldest receipt', value: (a: any) => ageOf(a).oldest || '' },
        { header: 'Days since last issue', value: (a: any) => (a.dsm == null ? '' : a.dsm) },
        { header: 'Status', value: (a: any) => en(E.ST[E.stOf(a)]) },
      ],
      rows: R,
    },
    {
      name: 'By warehouse',
      columns: [
        { header: 'Code', value: (x: any) => x.a.i },
        { header: 'Item', value: (x: any) => x.a.n },
        { header: 'Warehouse', value: (x: any) => E.whn(x.l.w) },
        { header: 'Stock', value: (x: any) => +x.l.st || 0 },
        { header: 'Avg age', value: (x: any) => (x.l.ag.avg == null ? '' : r0(x.l.ag.avg)) },
        ...AGB.map((b, k) => ({ header: en(b[2]), value: (x: any) => r0(x.l.ag.b[k]) })),
        { header: en(E.AG_OLD), value: (x: any) => r0(x.l.ag.old) },
      ],
      rows: perWh,
    },
  ]);
}
async function downloadExp() {
  const E = engine.value!;
  const R = fresh.value!.R;
  const EXB = E.EXB as any[];
  const agg: Record<string, any> = {};
  R.forEach((x: any) => {
    const o = (agg[x.a.i] = agg[x.a.i] || { a: x.a, q: 0, fq: 0, fw: 0, near: null, worst: 5, risk: 0, lots: 0 });
    o.q += x.q;
    o.lots++;
    o.risk += x.risk;
    if (x.fr != null) {
      o.fq += x.q;
      o.fw += x.fr * x.q;
    }
    if (!o.near || x.exp < o.near) o.near = x.exp;
    o.worst = Math.min(o.worst, EXB.indexOf(E.exBand(x)));
  });
  const sum = EXB.map((b) => {
    const L = R.filter((x: any) => E.exBand(x) === b);
    return { band: en(b[1]), lots: L.length, loss: L.filter((x: any) => x.risk > 0).length, left: r0(L.reduce((s: number, x: any) => s + x.risk, 0)) };
  });
  await exportWorkbook('Expiry and freshness', `Stock on ${E.SNAPD()}`, [
    {
      name: 'Summary',
      columns: [
        { header: 'Band', value: (s: any) => s.band },
        { header: 'Lots', value: (s: any) => s.lots },
        { header: 'With potential loss', value: (s: any) => s.loss },
        { header: 'Left at expiry', value: (s: any) => s.left },
      ],
      rows: sum,
    },
    {
      name: 'Lots',
      columns: [
        { header: 'Code', value: (x: any) => x.a.i },
        { header: 'Item', value: (x: any) => x.a.n },
        { header: 'Unit', value: (x: any) => x.a.u },
        { header: 'Category', value: (x: any) => x.a.cat },
        { header: 'Warehouse', value: (x: any) => E.whn(x.w) },
        { header: 'Lot', value: (x: any) => x.lot },
        { header: 'Creation date', value: (x: any) => x.mfg || '' },
        { header: 'Expiry', value: (x: any) => x.exp },
        { header: 'Days left', value: (x: any) => x.dl },
        { header: 'Total shelf life', value: (x: any) => x.life || '' },
        { header: 'Freshness %', value: (x: any) => (x.fr == null ? '' : r0(x.fr * 100)) },
        { header: 'Band', value: (x: any) => en(E.exBand(x)[1]) },
        { header: 'Qty', value: (x: any) => x.q },
        {
          header: String(E.useL('الاستهلاك', 'use')),
          value: (x: any) => {
            const u = E.useV(x.a.fw > 0 ? x.a.fw : x.a.rate);
            return u == null ? '' : r0(u);
          },
        },
        { header: 'Expected use', value: (x: any) => r0(x.cons) },
        { header: 'Left at expiry (potential loss)', value: (x: any) => r0(x.risk) },
        { header: 'Loss value', value: (x: any) => (x.loss == null ? '' : r0(x.loss)) },
        { header: 'Source', value: (x: any) => en(E.SRCN[x.src]) },
      ],
      rows: R,
    },
    {
      name: 'Per item',
      columns: [
        { header: 'Code', value: (o: any) => o.a.i },
        { header: 'Item', value: (o: any) => o.a.n },
        { header: 'Unit', value: (o: any) => o.a.u },
        { header: 'Lots', value: (o: any) => o.lots },
        { header: 'Qty', value: (o: any) => o.q },
        { header: 'Avg freshness %', value: (o: any) => (o.fq ? r0((o.fw / o.fq) * 100) : '') },
        { header: 'Nearest expiry', value: (o: any) => o.near },
        { header: 'Worst band', value: (o: any) => en(EXB[o.worst][1]) },
        { header: 'Potential loss', value: (o: any) => r0(o.risk) },
      ],
      rows: Object.values(agg),
    },
  ]);
}
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="inline-flex rounded-lg border border-line-strong bg-card p-0.5" role="tablist">
      <button v-for="t in [{ k: 'age', l: 'Aging' }, { k: 'exp', l: 'Freshness' }] as const" :key="t.k" role="tab" :aria-selected="tab === t.k" class="h-8 rounded-md px-4 text-[13px]" :class="tab === t.k ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'" @click="tab = t.k">{{ t.l }}</button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <label class="relative min-w-[200px] flex-1">
        <span class="sr-only">Search</span>
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="q" class="input pl-9" type="search" placeholder="Search name or code" />
      </label>
      <label class="sr-only" for="ag-cat">Category</label>
      <select id="ag-cat" v-model="cat" class="input w-auto">
        <option value="">All categories</option>
        <option v-for="c in opts.cats" :key="c" :value="c">{{ c }} · {{ engine?.catN(c) }}</option>
      </select>
      <label class="sr-only" for="ag-wh">Warehouse</label>
      <select id="ag-wh" class="input w-auto" :value="whEff" :disabled="!!E0?.WHF" :title="E0?.WHF ? 'Set by the warehouse above' : undefined" @change="whPick = ($event.target as HTMLSelectElement).value">
        <option value="">All warehouses</option>
        <option v-for="w in opts.whs" :key="w" :value="w">{{ engine?.whn(w) }}</option>
      </select>
    </div>
  </div>

  <!-- Aging -->
  <template v-if="aging">
    <div class="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <button
        v-for="k in kpis"
        :key="k.f"
        class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised/40"
        :class="flt === k.f && k.f ? 'border-ink/40 ring-1 ring-ink/20' : ''"
        @click="flt = flt === k.f ? '' : k.f"
      >
        <span class="text-[13px] text-ink-2">{{ k.l }}</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="k.warn && k.v ? 'text-bad' : ''">{{ fmt(k.v) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">{{ k.s }}</span>
      </button>
    </div>

    <section class="card card-pad mb-6">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[17px] font-semibold">Items by average stock age</h2>
        <span class="text-[13px] text-ink-3">Click a bar to filter the table</span>
      </div>
      <div class="flex h-[190px] items-end gap-2 sm:gap-4">
        <button v-for="(n, k) in aging.cnt" :key="k" class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" :aria-pressed="bk === k" :aria-label="`${aging.labels[k]}: ${n} items`" @click="bk = bk === k ? null : k">
          <span class="text-[13px] font-medium tabular-nums">{{ fmt(n) }}</span>
          <span class="w-full max-w-[46px] rounded-t transition-opacity" :style="{ height: (n / aging.max) * 150 + 'px', background: AGC[k], opacity: bk == null || bk === k ? 1 : 0.35 }" />
        </button>
      </div>
      <div class="mt-2 flex gap-2 sm:gap-4">
        <span v-for="(l, k) in aging.labels" :key="k" class="min-w-0 flex-1 text-center text-[11px] leading-tight text-ink-3">{{ l }}</span>
      </div>
    </section>

    <section class="card min-w-0">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 class="flex flex-wrap items-center gap-2 text-[17px] font-semibold">
          Item aging <span class="font-normal text-ink-3 tabular-nums">{{ fmt(aging.R.length) }}</span>
          <button v-if="bk != null" class="badge gap-1 hover:bg-line" @click="bk = null">{{ aging.labels[bk] }}<X :size="12" :stroke-width="1.5" /><span class="sr-only">Clear</span></button>
          <button v-if="flt" class="badge gap-1 hover:bg-line" @click="flt = ''">{{ FLT_LABEL[flt] }}<X :size="12" :stroke-width="1.5" /><span class="sr-only">Clear</span></button>
        </h2>
        <button class="btn btn-quiet btn-sm gap-2" @click="downloadAge"><Download :size="14" :stroke-width="1.5" />Excel</button>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th v-for="c in AGE_COLS" :key="c[0]" :class="c[2] ? 'num' : ''">
                <button class="inline-flex items-center gap-1 hover:text-ink" :class="asort === c[0] ? 'text-ink' : ''" @click="sortAge(c[0])">{{ c[1] }}<template v-if="asort === c[0]"><ArrowDown v-if="adir < 0" :size="12" :stroke-width="1.5" /><ArrowUp v-else :size="12" :stroke-width="1.5" /></template></button>
              </th>
              <th v-for="l in aging.labels.slice(0, 6)" :key="l" class="num">{{ l }}</th>
              <th v-for="c in [['old', aging.labels[6]], ['o90', 'Over 90 days %']]" :key="c[0]" class="num">
                <button class="inline-flex items-center gap-1 hover:text-ink" :class="asort === c[0] ? 'text-ink' : ''" @click="sortAge(c[0])">{{ c[1] }}<template v-if="asort === c[0]"><ArrowDown v-if="adir < 0" :size="12" :stroke-width="1.5" /><ArrowUp v-else :size="12" :stroke-width="1.5" /></template></button>
              </th>
              <th class="num">Last issue</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in aging.R.slice(0, shown)" :key="a.i" class="cursor-pointer transition-colors hover:bg-raised/60" @click="openItem(a.i)">
              <td class="min-w-[220px]"><p>{{ itemName(engine!, a.n) }}</p><p class="code">{{ a.i }}</p></td>
              <td class="num">{{ fmt(stOfW(a)) }}</td>
              <td class="num font-medium">{{ engine!.agT(ageOf(a)) }}</td>
              <td v-for="(v, k) in ageOf(a).b" :key="k" class="num" :class="v > 0 && +k >= 3 ? 'font-medium text-bad' : v > 0 && k === 2 ? 'font-medium text-tan-ink' : ''">{{ v > 0 ? fmt(v) : '' }}</td>
              <td class="num" :class="ageOf(a).old > 0 ? 'font-medium text-bad' : ''">{{ ageOf(a).old > 0 ? fmt(ageOf(a).old) : '' }}</td>
              <td class="num">{{ fmt(ageOf(a).o90 * 100) }}%</td>
              <td class="num whitespace-nowrap">{{ engine!.dsmT(a) }}</td>
              <td><StatusTags :item="a" /></td>
            </tr>
            <tr v-if="!aging.R.length"><td colspan="13" class="py-8 text-center text-ink-3">No matching items</td></tr>
          </tbody>
        </table>
      </div>
      <div v-if="aging.R.length > shown" class="flex h-12 items-center justify-between border-t border-line px-4 text-[13px] text-ink-3">
        <span class="tabular-nums">{{ fmt(shown) }} of {{ fmt(aging.R.length) }} items</span>
        <button class="text-good hover:text-ink" @click="shown += 150">Show more</button>
      </div>
      <p class="border-t border-line px-5 py-3 text-[13px] text-ink-3">“≥” includes opening stock from before 2026. Age since receipt of the quantity on hand (oldest out first). Picking a warehouse shows that warehouse only.</p>
    </section>
  </template>

  <!-- Freshness -->
  <template v-if="fresh">
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <label class="sr-only" for="ag-fr">Freshness</label>
      <select id="ag-fr" v-model="fr" class="input w-auto">
        <option value="">All freshness</option>
        <option v-for="f in fresh.FRB" :key="f.key" :value="f.key">Freshness {{ f.label }}</option>
      </select>
      <label class="sr-only" for="ag-src">Source</label>
      <select id="ag-src" v-model="src" class="input w-auto">
        <option value="">All sources</option>
        <option v-for="s in fresh.SRCN" :key="s.key" :value="s.key">{{ s.label }}</option>
      </select>
      <label class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="loss" type="checkbox" class="h-4 w-4 accent-ink" />With potential loss only</label>
    </div>

    <div class="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <button v-for="b in fresh.bands" :key="b.key" class="card flex flex-col border-l-[6px] p-4 text-left hover:bg-raised/40" :style="{ borderLeftColor: EXC[b.key] }" :class="band === b.key ? 'ring-1 ring-ink/30' : ''" @click="band = band === b.key ? null : b.key">
        <span class="text-[13px] leading-snug text-ink-2">{{ b.label }}</span>
        <span class="mt-2 text-[24px] leading-none font-medium tabular-nums">{{ fmt(b.n) }}</span>
        <span class="mt-auto pt-2 text-xs text-ink-3">lots<template v-if="b.nLoss"> · loss in {{ fmt(b.nLoss) }}</template></span>
      </button>
    </div>

    <div class="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="card card-pad flex min-h-[116px] flex-col">
        <span class="text-[13px] text-ink-2">Average freshness</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fresh.avgFr == null ? '—' : fmt(fresh.avgFr) + '%' }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">{{ fmt(fresh.nFr) }} lots with known freshness</span>
      </div>
      <button class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised/40" :class="loss ? 'ring-1 ring-ink/30' : ''" @click="loss = !loss">
        <span class="text-[13px] text-ink-2">Lots with potential loss</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="fresh.nLoss ? 'text-bad' : ''">{{ fmt(fresh.nLoss) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">{{ fresh.hasC ? fmt(fresh.lossSum) + ' SAR' : 'Click to filter' }}</span>
      </button>
      <button class="card card-pad flex min-h-[116px] flex-col text-left hover:bg-raised/40" :class="fr === 'f0' ? 'ring-1 ring-ink/30' : ''" @click="fr = fr === 'f0' ? '' : 'f0'">
        <span class="text-[13px] text-ink-2">Freshness under 25%</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(fresh.nF0) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">Click to filter</span>
      </button>
      <div class="card card-pad flex min-h-[116px] flex-col">
        <span class="text-[13px] text-ink-2">Food items</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(fresh.food) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">With dates: {{ fmt(fresh.dated) }}</span>
      </div>
    </div>

    <section v-if="fresh.all.length" class="card card-pad mb-6">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[17px] font-semibold">Expiring over 12 months</h2>
        <span class="text-[13px] text-ink-3">Click a month to filter · {{ fresh.hasC ? 'SAR' : 'lots' }}</span>
      </div>
      <div class="overflow-x-auto">
        <div class="min-w-[560px]">
          <div class="flex h-[190px] items-end gap-1.5">
            <button v-for="m in fresh.monthBars" :key="m.key" class="flex h-full min-w-0 flex-1 flex-col items-center justify-end" :style="{ opacity: !mon || mon === m.key ? 1 : 0.35 }" :title="`${m.label}: used before expiry ${fmt(m.used)}, potential loss ${fmt(m.lost)}`" @click="mon = mon === m.key ? null : m.key">
              <span class="mb-1 text-[11px] text-ink-3 tabular-nums">{{ m.used + m.lost ? fmt(m.used + m.lost) : '' }}</span>
              <span class="w-full max-w-[24px] rounded-t bg-bad" :style="{ height: (m.lost / fresh.mmax) * 150 + 'px' }" />
              <span class="w-full max-w-[24px] bg-teal" :class="m.lost ? '' : 'rounded-t'" :style="{ height: (m.used / fresh.mmax) * 150 + 'px' }" />
            </button>
          </div>
          <div class="mt-2 flex gap-1.5">
            <span v-for="m in fresh.monthBars" :key="m.key" class="min-w-0 flex-1 text-center text-[11px] text-ink-3">{{ m.label }}</span>
          </div>
        </div>
      </div>
      <div class="mt-3 flex gap-4 text-[13px] text-ink-2">
        <span class="inline-flex items-center gap-1.5"><i class="h-2.5 w-2.5 rounded-sm bg-teal" />Used before expiry</span>
        <span class="inline-flex items-center gap-1.5"><i class="h-2.5 w-2.5 rounded-sm bg-bad" />Potential loss</span>
      </div>
    </section>
    <p v-else class="notice">No matching expiry dates. Upload the expiry report or shelf life in Settings.</p>

    <section class="card min-w-0">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 class="flex flex-wrap items-center gap-2 text-[17px] font-semibold">
          Lots <span class="font-normal text-ink-3 tabular-nums">{{ fmt(fresh.R.length) }}</span>
          <span v-if="fresh.lossV" class="text-[13px] font-normal text-bad">potential loss {{ fmt(fresh.lossV) }} SAR</span>
          <button v-if="band" class="badge gap-1 hover:bg-line" @click="band = null">{{ fresh.bands.find((b) => b.key === band)?.label }}<X :size="12" :stroke-width="1.5" /></button>
          <button v-if="mon" class="badge gap-1 hover:bg-line" @click="mon = null">{{ mon === 'exp' ? 'Expired' : mon }}<X :size="12" :stroke-width="1.5" /></button>
          <button v-if="fr" class="badge gap-1 hover:bg-line" @click="fr = ''">Freshness: {{ fresh.FRB.find((f) => f.key === fr)?.label }}<X :size="12" :stroke-width="1.5" /></button>
          <button v-if="loss" class="badge gap-1 hover:bg-line" @click="loss = false">With potential loss<X :size="12" :stroke-width="1.5" /></button>
          <button v-if="src" class="badge gap-1 hover:bg-line" @click="src = ''">{{ fresh.SRCN.find((s) => s.key === src)?.label }}<X :size="12" :stroke-width="1.5" /></button>
        </h2>
        <button class="btn btn-quiet btn-sm gap-2" @click="downloadExp"><Download :size="14" :stroke-width="1.5" />Excel</button>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th v-for="c in LOT_COLS" :key="c[1]" :class="c[2] ? 'num' : ''">
                <button v-if="c[0]" class="inline-flex items-center gap-1 hover:text-ink" :class="esort === c[0] ? 'text-ink' : ''" @click="sortExp(c[0])">{{ c[1] }}<template v-if="esort === c[0]"><ArrowDown v-if="edir < 0" :size="12" :stroke-width="1.5" /><ArrowUp v-else :size="12" :stroke-width="1.5" /></template></button>
                <template v-else>{{ c[1] }}</template>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(x, j) in fresh.R.slice(0, shown)" :key="j" class="cursor-pointer transition-colors hover:bg-raised/60" @click="openItem(x.a.i)">
              <td class="min-w-[220px]"><p>{{ itemName(engine!, x.a.n) }}</p><p class="code">{{ x.a.i }}</p></td>
              <td class="whitespace-nowrap">{{ engine!.whn(x.w) }}</td>
              <td class="code whitespace-nowrap">{{ x.lot }}</td>
              <td class="num whitespace-nowrap">{{ x.exp }}<span class="block text-xs text-ink-3">{{ fmt(x.dl) }} d</span></td>
              <td class="num whitespace-nowrap">
                <template v-if="x.fr == null">—</template>
                <span v-else class="inline-flex items-center gap-2"><span class="h-1.5 w-12 rounded-full bg-raised"><span class="block h-1.5 rounded-full" :style="{ width: x.fr * 100 + '%', background: EXC[bandKey(x)] }" /></span>{{ fmt(x.fr * 100) }}%</span>
              </td>
              <td class="num">{{ fmt(x.q) }}</td>
              <td class="num">{{ fmt(x.cons) }}</td>
              <td class="num" :class="x.risk > 0 ? 'font-medium text-bad' : ''">{{ x.risk > 0 ? fmt(x.risk) : '0' }}</td>
              <td class="num">{{ x.loss ? fmt(x.loss) : '—' }}</td>
              <td class="whitespace-nowrap">
                <span class="badge" :class="EXBADGE[bandKey(x)]">{{ en(engine!.EXS(x)) }}</span>
                <span v-if="x.byFr" class="block text-xs text-ink-3">by freshness</span>
              </td>
              <td class="text-[13px] whitespace-nowrap text-ink-3">{{ en(engine!.SRCN[x.src]) }}</td>
            </tr>
            <tr v-if="!fresh.R.length"><td colspan="11" class="py-8 text-center text-ink-3">No matching lots</td></tr>
          </tbody>
        </table>
      </div>
      <div v-if="fresh.R.length > shown" class="flex h-12 items-center justify-between border-t border-line px-4 text-[13px] text-ink-3">
        <span class="tabular-nums">{{ fmt(shown) }} of {{ fmt(fresh.R.length) }} lots</span>
        <button class="text-good hover:text-ink" @click="shown += 150">Show more</button>
      </div>
    </section>
  </template>
</template>
