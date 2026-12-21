<script setup lang="ts">
import { computed, ref } from 'vue';
import { Coffee, Search } from 'lucide-vue-next';
import { fmt } from '@/format';
import Modal from '@/components/Modal.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import { openItem, useEngine } from './engine';
import { STATUS_TONE, coverText, en, itemName, toneClass } from './engine/labels';
import StatusTags from './StatusTags.vue';

// The artifact's Mugs tab: the daily mug report (stock by region) and the mug status list (renderMugs, mugRows, mugSOH).
const { engine, version } = useEngine();
const view = ref<'soh' | 'status'>('soh');
const q = ref('');
const hideZero = ref(false);
const filter = ref('');
const sort = ref<{ k: string; dir: 1 | -1 }>({ k: 'v', dir: -1 });
const shown = ref(150);
const img = (f: string) => `/${f}`;
const match = (s: string, i: string) => {
  const n = q.value.trim().toLowerCase();
  return !n || s.toLowerCase().includes(n) || i.toLowerCase().includes(n);
};

// ---------- stock by region ----------
interface Row { i: string; nm: string; sys: string; u: string; q: Record<string, number>; t: number; img: string | null; link: number | null; a: any }
const cols = computed<[string, string][]>(() => (version.value, engine.value ? engine.value.MGW.map((c: any) => [c[0], en(c[1])]) : []));
const soh = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const W = E.mugSOH();
  const row = (i: string): Row => {
    const o = W[i] || { q: {}, t: 0, n: '', u: '' };
    const a = E.IT[i];
    const c = E.MUGCAT[i];
    return { i, nm: itemName(E, c?.[3] || (a ? a.n : o.n || i)), sys: itemName(E, a ? a.n : o.n || ''), u: (a && E.uomOf(i, a)) || o.u || '', q: o.q, t: o.t, img: c?.[0] ?? null, link: c ? c[4] : null, a };
  };
  const inCat = new Set(Object.keys(E.MUGCAT));
  const groups = E.MGG.map(([g, l]: [string, unknown]) => ({
    g,
    label: en(l),
    oth: false,
    rows: Object.entries(E.MUGCAT as Record<string, any[]>)
      .filter(([, c]) => c[1] === g)
      .sort((x, y) => x[1][2] - y[1][2])
      .map(([i]) => row(i)),
  }));
  groups.push({ g: 'oth', label: 'Other mugs, not in the daily mug report', oth: true, rows: (Object.values(W) as any[]).filter((o) => !inCat.has(o.i) && o.t > 0).sort((x, y) => y.t - x.t).map((o) => row(o.i)) });
  const sum = (R: Row[], k?: string) => R.reduce((t, r) => t + ((k ? r.q[k] : r.t) || 0), 0);
  const G = groups
    .map((x: any) => {
      const rows = x.rows.filter((r: Row) => match(`${r.nm} ${r.sys}`, r.i) && (!hideZero.value || r.t > 0));
      return { ...x, rows, tot: Object.fromEntries(cols.value.map(([k]) => [k, sum(rows, k)])), t: sum(rows) };
    })
    .filter((x: any) => x.rows.length);
  const main = G.filter((x: any) => !x.oth);
  const gt = Object.fromEntries(cols.value.map(([k]) => [k, main.reduce((t: number, x: any) => t + x.tot[k], 0)]));
  return { G, gt, gtt: main.reduce((t: number, x: any) => t + x.t, 0) };
});
// The grand total and regions, unfiltered, for the summary.
const totals = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const W = E.mugSOH();
  const inCat = (i: string) => !!E.MUGCAT[i] && E.MUGCAT[i][1];
  const by: Record<string, number> = {};
  let t = 0;
  for (const o of Object.values(W) as any[]) {
    if (!inCat(o.i)) continue;
    t += o.t;
    for (const [k, v] of Object.entries(o.q)) by[k] = (by[k] || 0) + (v as number);
  }
  return { t, by };
});

// ---------- status list ----------
const ST_LABEL = (E: any, o: any) => en(E.mugSt(o));
const stKey = (o: any) => (o.k === 'act' ? o.s : o.k);
const FILTERS: [string, string, (o: any) => boolean][] = [
  ['', 'All mugs', () => true],
  ['so', 'Near stockout', (o) => o.s === 'so' && o.k === 'act'],
  ['ov', 'Overstock / approaching', (o) => o.k === 'act' && (o.s === 'ov' || o.s === 'near')],
  ['a', 'Slow / slowing', (o) => o.k === 'act' && o.s === 'a'],
  ['ok', 'Healthy', (o) => o.k === 'act' && o.s === 'ok'],
  ['hold', 'Awaiting a decision (idle)', (o) => o.k === 'hold'],
  ['disc', 'Discontinued', (o) => o.k === 'disc'],
  ['po', 'With open POs', (o) => o.po > 0],
];
const status = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const { A, hasS } = E.mugRows();
  const hasC = !!E.store.cost;
  const f = FILTERS.find((x) => x[0] === filter.value)?.[2] ?? (() => true);
  const key: Record<string, (o: any) => number | string> = {
    n: (o) => o.n,
    st: (o) => o.st,
    rate: (o) => o.rate,
    cov: (o) => (o.cov == null ? -1 : o.cov === Infinity ? 1e9 : o.cov),
    po: (o) => o.po,
    v: (o) => o.v ?? -1,
    sl: (o) => (o.sl ? o.sl.net : -1),
    s: (o) => ({ so: 1, ov: 2, near: 3, a: 4, ok: 5, hold: 6, disc: 7 })[stKey(o) as 'so'] ?? 9,
  };
  const kf = key[sort.value.k] ?? key.v;
  const R = (A as any[])
    .filter((o) => f(o) && match(String(o.n), o.i))
    .sort((x, y) => {
      const a = kf(x);
      const b = kf(y);
      return (typeof a === 'string' ? a.localeCompare(String(b)) : (a as number) - (b as number)) * sort.value.dir;
    });
  const sum = (fn: (o: any) => number) => (A as any[]).reduce((t, o) => t + (fn(o) || 0), 0);
  const segs = ['so', 'ov', 'near', 'a', 'ok', 'hold', 'disc']
    .map((k) => ({ k, label: en(E.MGST[k] || E.ST[k]), n: (A as any[]).filter((o) => stKey(o) === k).length }))
    .filter((x) => x.n);
  return {
    R,
    hasC,
    hasS,
    counts: Object.fromEntries(FILTERS.map(([k, , fn]) => [k, (A as any[]).filter(fn).length])),
    value: sum((o) => o.v),
    sales: sum((o) => o.sl && o.sl.net),
    po: sum((o) => o.po),
    poItems: (A as any[]).filter((o) => o.po > 0).length,
    segs,
    total: A.length,
    year: String(E.SNAPD()).slice(0, 4),
  };
});
const SEG_COLOR: Record<string, string> = { so: 'bg-bad', ov: 'bg-tan', near: 'bg-[#e6d3b6]', a: 'bg-ink-3/40', ok: 'bg-good', hold: 'bg-ink-3/20', disc: 'bg-bad/50' };
function sortBy(k: string) {
  sort.value = sort.value.k === k ? { k, dir: (sort.value.dir * -1) as 1 | -1 } : { k, dir: k === 'n' ? 1 : -1 };
}
const zoom = ref<{ img: string; name: string; i: string; t: number } | null>(null);
const M = (x: number) => (x >= 1e6 ? `${fmt(x / 1e6, 2)} M` : `${fmt(x / 1e3)} k`);
</script>

<template>
  <div v-if="totals" class="card card-pad mb-6 flex flex-wrap items-end gap-x-10 gap-y-4">
    <div>
      <p class="text-[13px] text-ink-2">Mugs in stock</p>
      <p class="mt-2 text-[30px] leading-none font-medium tabular-nums"><NumberTicker :value="totals.t" :decimal-places="0" :duration="600" /></p>
      <p class="mt-2 text-[13px] text-ink-3">Usable stock of the mugs in the daily report</p>
    </div>
    <dl class="flex flex-wrap gap-x-8 gap-y-3">
      <div v-for="[k, label] in cols" :key="k">
        <dt class="text-[13px] text-ink-3">{{ label }}</dt>
        <dd class="mt-1 font-medium tabular-nums">{{ fmt(totals.by[k] ?? 0) }}</dd>
      </div>
    </dl>
  </div>

  <div class="mb-4 flex flex-wrap items-center gap-3">
    <div class="inline-flex rounded-lg border border-line-strong bg-card p-0.5" role="tablist">
      <button v-for="[k, l] in ([['soh', 'Stock by region'], ['status', 'Mug status']] as const)" :key="k" role="tab" :aria-selected="view === k" class="h-8 rounded-md px-3 text-[13px] transition-colors" :class="view === k ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'" @click="view = k">{{ l }}</button>
    </div>
    <label class="relative min-w-[220px] max-w-sm flex-1">
      <span class="sr-only">Search</span>
      <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
      <input v-model="q" class="input pl-9" type="search" placeholder="Search mug or code" />
    </label>
    <label v-if="view === 'soh'" class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="hideZero" type="checkbox" class="h-4 w-4 accent-ink" />Hide mugs with no stock</label>
  </div>

  <!-- stock by region -->
  <template v-if="view === 'soh' && soh">
    <section v-for="g in soh.G" :key="g.g" class="card mb-6 min-w-0">
      <div class="flex items-baseline justify-between gap-3 border-b border-line px-5 py-4">
        <h2 class="text-[17px] font-semibold">{{ g.label }}</h2>
        <p class="text-[13px] text-ink-3 tabular-nums">{{ g.rows.length }} mugs · {{ fmt(g.t) }} in stock</p>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th class="w-16"><span class="sr-only">Picture</span></th>
              <th>Mug</th>
              <th v-for="[k, label] in cols" :key="k" class="num">{{ label }}</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in g.rows" :key="r.i" :class="r.a ? 'cursor-pointer transition-colors hover:bg-raised/60' : ''" @click="r.a && openItem(r.i)">
              <td class="py-2">
                <button v-if="r.img" class="block h-12 w-12 overflow-hidden rounded-lg border border-line bg-white focus-visible:outline-2 focus-visible:outline-teal" :aria-label="`Larger picture of ${r.nm}`" @click.stop="zoom = { img: r.img, name: r.nm, i: r.i, t: r.t }">
                  <img :src="img(r.img)" :alt="r.nm" loading="lazy" class="h-full w-full object-contain" />
                </button>
                <span v-else class="grid h-12 w-12 place-items-center rounded-lg bg-raised text-ink-3" title="No picture"><Coffee :size="16" :stroke-width="1.5" /></span>
              </td>
              <td class="min-w-[220px]">
                <p>{{ r.nm }}</p>
                <p class="text-[13px] text-ink-3"><span class="code">{{ r.i }}</span>{{ r.u ? ` · ${r.u}` : '' }}<template v-if="r.sys && r.sys !== r.nm"> · {{ r.sys }}</template></p>
                <div class="mt-1 flex flex-wrap gap-1">
                  <StatusTags v-if="r.a" :item="r.a" />
                  <span v-if="r.link === 1" class="badge badge-tan" :title="`Linked by a guess from “${r.nm}” in the mug report; the team to confirm`">Link to confirm</span>
                  <span v-else-if="r.link === 2" class="badge" title="Picture of the base design of the same mug">Base-design picture</span>
                </div>
              </td>
              <td v-for="[k] in cols" :key="k" class="num" :class="!r.q[k] ? 'text-ink-3' : r.q[k] < 0 ? 'text-bad' : ''">{{ fmt(r.q[k] ?? 0) }}</td>
              <td class="num font-medium" :class="r.t === 0 ? 'text-ink-3' : ''">{{ fmt(r.t) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="bg-raised/50">
              <td></td>
              <td class="h-11 px-3 font-medium">{{ g.oth ? 'Total, not in the grand total' : `Total ${g.label}` }}</td>
              <td v-for="[k] in cols" :key="k" class="num h-11 px-3 font-medium">{{ fmt(g.tot[k] ?? 0) }}</td>
              <td class="num h-11 px-3 font-medium">{{ fmt(g.t) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
    <div v-if="soh.G.length" class="card mb-6 overflow-x-auto">
      <table class="table">
        <tbody>
          <tr>
            <td class="h-12 px-5 font-medium">Grand total (hot + cold + Stanley)</td>
            <td v-for="[k, label] in cols" :key="k" class="num font-medium"><span class="block text-[12px] font-normal text-ink-3">{{ label }}</span>{{ fmt(soh.gt[k]) }}</td>
            <td class="num font-medium"><span class="block text-[12px] font-normal text-ink-3">Total</span>{{ fmt(soh.gtt) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="py-8 text-center text-ink-3">No mugs match</p>
  </template>

  <!-- mug status -->
  <template v-if="view === 'status' && status && engine">
    <div class="mb-6 grid gap-4 sm:grid-cols-3">
      <div v-if="status.hasC" class="card card-pad"><p class="text-[13px] text-ink-2">Mug stock value</p><p class="mt-2 text-[24px] leading-none font-medium tabular-nums">{{ M(status.value) }}</p><p class="mt-2 text-[13px] text-ink-3">SAR at cost</p></div>
      <div v-if="status.hasS" class="card card-pad"><p class="text-[13px] text-ink-2">Mug B2B sales {{ status.year }}</p><p class="mt-2 text-[24px] leading-none font-medium tabular-nums">{{ M(status.sales) }}</p><p class="mt-2 text-[13px] text-ink-3">SAR net</p></div>
      <div class="card card-pad"><p class="text-[13px] text-ink-2">Open PO quantity</p><p class="mt-2 text-[24px] leading-none font-medium tabular-nums">{{ fmt(status.po) }}</p><p class="mt-2 text-[13px] text-ink-3">on {{ status.poItems }} items</p></div>
    </div>

    <div class="card card-pad mb-6">
      <h2 class="mb-3 text-[17px] font-semibold">Mugs by status</h2>
      <div class="flex h-6 overflow-hidden rounded-md">
        <button v-for="s in status.segs" :key="s.k" :class="SEG_COLOR[s.k]" :style="{ flex: s.n }" :title="`${s.label}: ${s.n}`" :aria-label="`${s.label}: ${s.n}`" @click="filter = s.k === 'near' ? 'ov' : s.k"></button>
      </div>
      <div class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
        <span v-for="s in status.segs" :key="s.k" class="inline-flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" :class="SEG_COLOR[s.k]"></span>{{ s.label }} <span class="tabular-nums text-ink-3">{{ s.n }}</span></span>
      </div>
    </div>

    <div class="mb-4 flex flex-wrap gap-2">
      <button v-for="[k, l] in FILTERS" :key="k" class="btn btn-sm" :class="filter === k ? '' : 'btn-quiet'" @click="filter = k; shown = 150">{{ l }} <span class="tabular-nums opacity-70">{{ status.counts[k] }}</span></button>
    </div>

    <div class="card min-w-0">
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th class="w-16"><span class="sr-only">Picture</span></th>
              <th v-for="[k, l, n] in ([['n', 'Item', 0], ['s', 'Status', 0], ['st', 'Stock', 1], ['rate', 'Daily use', 1], ['cov', 'Cover (days)', 1], ['po', 'Open POs', 1], ...(status.hasC ? [['v', 'Value (SAR)', 1]] : []), ...(status.hasS ? [['sl', `B2B sales ${status.year}`, 1]] : [])] as [string, string, number][])" :key="k" :class="n ? 'num' : ''">
                <button class="hover:text-ink" :class="sort.k === k ? 'text-ink' : ''" @click="sortBy(k)">{{ l }}{{ sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : '' }}</button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in status.R.slice(0, shown)" :key="o.i + o.k" :class="o.k === 'act' ? 'cursor-pointer transition-colors hover:bg-raised/60' : ''" @click="o.k === 'act' && openItem(o.i)">
              <td class="py-2">
                <img v-if="engine.MUGCAT[o.i]?.[0]" :src="img(engine.MUGCAT[o.i][0])" :alt="o.n" loading="lazy" class="h-12 w-12 rounded-lg border border-line bg-white object-contain" />
                <span v-else class="grid h-12 w-12 place-items-center rounded-lg bg-raised text-ink-3"><Coffee :size="16" :stroke-width="1.5" /></span>
              </td>
              <td class="min-w-[220px]"><p>{{ itemName(engine, o.n) }}</p><p class="code">{{ o.i }}{{ o.u ? ` · ${o.u}` : '' }}</p></td>
              <td><StatusTags v-if="o.a" :item="o.a" /><span v-else class="badge" :class="toneClass(STATUS_TONE[stKey(o)] ?? 'quiet')">{{ ST_LABEL(engine, o) }}</span></td>
              <td class="num">{{ fmt(o.st) }}</td>
              <td class="num">{{ o.rate > 0 ? fmt(o.rate, 1) : '—' }}</td>
              <td class="num">{{ o.k === 'act' ? coverText(o.cov) : '—' }}</td>
              <td class="num">{{ o.po > 0 ? fmt(o.po) : '—' }}</td>
              <td v-if="status.hasC" class="num">{{ o.v != null ? fmt(o.v) : '—' }}</td>
              <td v-if="status.hasS" class="num">{{ o.sl && o.sl.net ? fmt(o.sl.net) : '—' }}</td>
            </tr>
            <tr v-if="!status.R.length"><td colspan="9" class="py-8 text-center text-ink-3">No mugs match this filter</td></tr>
          </tbody>
        </table>
      </div>
      <div v-if="status.R.length" class="flex h-12 items-center justify-between border-t border-line px-4 text-[13px] text-ink-3">
        <span class="tabular-nums">{{ fmt(Math.min(shown, status.R.length)) }} of {{ fmt(status.R.length) }} mugs</span>
        <button v-if="shown < status.R.length" class="text-good hover:text-ink" @click="shown += 300">Show more</button>
      </div>
    </div>
  </template>

  <Modal v-if="zoom" :title="zoom.name" @close="zoom = null">
    <img :src="img(zoom.img)" :alt="zoom.name" class="mx-auto max-h-[60vh] rounded-xl bg-white object-contain" />
    <p class="mt-3 text-center text-[13px] text-ink-3"><span class="code">{{ zoom.i }}</span> · {{ fmt(zoom.t) }} in stock</p>
  </Modal>
</template>
