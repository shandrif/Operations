<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Download, Search } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';
import StatusTags from './StatusTags.vue';

// Item status (artifact renderItems): every item in scope with lead time, stock, use, cover, status, ABC, freshness,
// open POs, next delivery and stock age; filters, sorting and the Excel download the artifact has.
const { engine, version } = useEngine();

const q = ref('');
const st = ref('');
const cat = ref('');
const E0: any = engine.value; // filters another screen set on the engine before opening this one
const abc = ref<string>(E0?.IXV.abc ?? '');
const food = ref(false);
const po = ref(false);
const sort = ref('pts');
const dir = ref(-1);
const lim = ref(150);
watch([q, st, cat, abc, food, po], () => (lim.value = 150));

const opts = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const cats = [...new Set((E.ITEMS as any[]).map((a) => a.cat).filter(Boolean))].sort() as string[];
  return {
    statuses: Object.keys(E.ST).map((k) => ({ k, l: en(E.ST[k]) })),
    cats: cats.map((c) => ({ k: c, l: `${c} · ${E.catN(c)}` })),
    abcs: ['A', 'B', 'C'].map((k) => ({ k, l: en(E.ABCN[k]) })),
    useLabel: E.useL('الاستهلاك', 'use') as string,
  };
});

const rows = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const s = q.value.trim().toLowerCase();
  const R = (E.scopeItems() as any[]).filter(
    (a) =>
      (!s || (a.n || '').toLowerCase().includes(s) || a.i.toLowerCase().includes(s)) &&
      (!st.value || E.stOf(a) === st.value) &&
      (!cat.value || a.cat === cat.value) &&
      (!food.value || E.isFood(a)) &&
      (!po.value || a.poQ > 0) &&
      (!abc.value || a.abc === abc.value),
  );
  const keys: Record<string, (a: any) => any> = {
    lt: (a) => {
      const x = E.supInfo(a);
      return x.lt + (x.def ? 0.5 : 0);
    },
    abc: (a) => ({ A: 1, B: 2, C: 3 })[a.abc as 'A'] || 4,
    pts: (a) => E.pts(a),
    st: (a) => +a.st || 0,
    cov: (a) => (a.cov == null ? -1 : a.cov === Infinity ? 1e9 : a.cov),
    ci: (a) => (a.covInc == null ? -1 : a.covInc === Infinity ? 1e9 : a.covInc),
    fr: (a) => {
      const x = E.nearestLot(a);
      return x && x.fr != null ? x.fr : 2;
    },
    po: (a) => a.poQ || 0,
    age: (a) => (a.ag && a.ag.avg != null ? a.ag.avg : -1),
    n: (a) => a.n || '',
  };
  const key = keys[sort.value] || keys.pts;
  R.sort((x, y) => {
    const a = key(x),
      b = key(y);
    return (typeof a === 'string' ? a.localeCompare(b) : a - b) * dir.value;
  });
  return R.map((a) => {
    const x = E.nearestLot(a);
    const pol: any[] = a.inc ? a.inc.po : [];
    const ND = E.nextDel(a);
    const SI = E.supInfo(a);
    const band = x ? E.exBand(x)[0] : null;
    return {
      a,
      name: itemName(E, a.n),
      unit: E.uomOf(a.i, a) || '—',
      lt: SI.lt,
      ltNote: SI.def ? 'Default' : E.supTypeT(SI.t) + (SI.sf ? ` · +${fmt(SI.sf)} safety` : ''),
      st: +a.st || 0,
      use: E.useT(a.fw > 0 ? a.fw : a.rate),
      cov: E.covT(a.cov),
      covInc: E.covT(a.covInc),
      abc: a.abc || '',
      turn: a.turn != null && a.turn < 99 ? `${fmt(a.turn, 1)} turns/yr` : '',
      nonFood: !x && !E.isFood(a),
      fr: x ? x.fr : null,
      frText: x ? E.freshT(x) : '',
      band,
      exp: x ? x.exp : null,
      expLabel: x ? E.EXS(x)[1] : '',
      poQ: a.poQ > 0 ? a.poQ : 0,
      poN: new Set(pol.map((p) => p[0])).size,
      poC: a.poC || 0,
      nd: ND,
      age: a.ag ? E.agT(a.ag) : '—',
    };
  });
});
const shown = computed(() => rows.value.slice(0, lim.value));

function setSort(k: string) {
  if (sort.value === k) dir.value *= -1;
  else {
    sort.value = k;
    dir.value = k === 'n' ? 1 : -1;
  }
}

// Expiry bands: expired / high risk are red, risk / caution tan, monitor neutral, safe green.
const bandBadge = (b: string | null) => (b === 'x' || b === 'r' ? 'badge-bad' : b === 'o' || b === 'y' ? 'badge-tan' : b === 's' ? 'badge-good' : '');
const bandBar = (b: string | null) => (b === 'x' || b === 'r' ? 'bg-bad' : b === 'o' || b === 'y' ? 'bg-tan' : b === 's' ? 'bg-good' : 'bg-ink-3');
const abcBadge = (k: string) => (k === 'A' ? 'badge-good' : k === 'B' ? 'badge-tan' : k === 'C' ? 'badge-bad' : '');

const exporting = ref(false);
async function download() {
  const E = engine.value;
  if (!E) return;
  exporting.value = true;
  try {
    const R = rows.value.map((r) => r.a);
    const n = (v: any) => (v === '' || v == null ? null : v);
    const data = R.map((a) => {
      const x = E.nearestLot(a);
      const nx = (E.nextDel(a) || {}).d || '';
      const r_ = a.fw > 0 ? a.fw : a.rate || 0;
      const SI = E.supInfo(a);
      return [
        a.i, a.n, E.uomOf(a.i, a), SI.lt, SI.sf, SI.def ? 'Default' : E.supTypeT(SI.t), a.cat, a.abc || '',
        a.turn != null && a.turn < 99 ? Math.round(a.turn * 10) / 10 : '', a.mv ?? '', +a.st || 0, Math.round(E.useV(r_) || 0),
        a.cov === Infinity || a.cov == null ? '' : Math.round(a.cov), a.covInc === Infinity || a.covInc == null ? '' : Math.round(a.covInc),
        en(E.ST[E.stOf(a)]), x && x.fr != null ? Math.round(x.fr * 100) : E.isFood(a) ? '' : 'Non-food', x ? x.exp : '',
        a.poQ || 0, a.poC || 0, nx, a.ag && a.ag.avg != null ? Math.round(a.ag.avg) : '', E.supOf(a.i) || '',
      ];
    });
    const heads = ['Code', 'Item', 'Unit', 'Lead time (days)', 'Safety days', 'Supplier type', 'Category', 'ABC', 'Turns/yr', 'Issuing weeks of 16', 'Stock', opts.value?.useLabel ?? 'Use', 'Lasts (days)', 'With confirmed incoming (d)', 'Status', 'Freshness %', 'Nearest expiry', 'Open PO qty', 'With delivery plan', 'Next delivery', 'Stock age', 'Supplier'];
    await exportWorkbook(`item_status_${E.SNAPD()}`, `Item status · stock on ${E.SNAPD()}`, [
      { name: 'Item status', columns: heads.map((h, k) => ({ header: h, value: (r: any[]) => n(r[k]) })), rows: data },
    ]);
  } finally {
    exporting.value = false;
  }
}

const cols: { k?: string; l: string; num?: boolean }[] = [
  { k: 'n', l: 'Item' },
  { l: 'Unit', num: true },
  { k: 'lt', l: 'Lead time (days)', num: true },
  { k: 'st', l: 'Stock', num: true },
  { l: 'use', num: true },
  { k: 'cov', l: 'Lasts (days)', num: true },
  { k: 'ci', l: 'With confirmed incoming (d)', num: true },
  { l: 'Status' },
  { k: 'abc', l: 'ABC' },
  { k: 'fr', l: 'Freshness', num: true },
  { l: 'Nearest expiry', num: true },
  { k: 'po', l: 'Open PO', num: true },
  { l: 'Next delivery', num: true },
  { k: 'age', l: 'Stock age', num: true },
];
</script>

<template>
  <div v-if="opts" class="card card-pad">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div class="relative min-w-[220px] flex-1">
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="q" class="input pl-9" placeholder="Search by name or code" aria-label="Search items" />
      </div>
      <select v-model="st" class="input w-auto" aria-label="Status">
        <option value="">All statuses</option>
        <option v-for="o in opts.statuses" :key="o.k" :value="o.k">{{ o.l }}</option>
      </select>
      <select v-model="cat" class="input w-auto max-w-[220px]" aria-label="Category">
        <option value="">All categories</option>
        <option v-for="o in opts.cats" :key="o.k" :value="o.k">{{ o.l }}</option>
      </select>
      <select v-model="abc" class="input w-auto" aria-label="ABC class">
        <option value="">All ABC classes</option>
        <option v-for="o in opts.abcs" :key="o.k" :value="o.k">{{ o.l }}</option>
      </select>
      <label class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="food" type="checkbox" class="h-4 w-4 accent-ink" />Food only</label>
      <label class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="po" type="checkbox" class="h-4 w-4 accent-ink" />Has an open PO</label>
      <button class="btn btn-quiet btn-sm gap-2" :disabled="exporting" @click="download"><Download :size="14" :stroke-width="1.5" />Download Excel</button>
    </div>
    <p class="mb-3 text-[13px] text-ink-2">
      <span class="tabular-nums">{{ fmt(rows.length) }}</span> items. Open any item for everything about it: forecast, distribution, POs, aging and expiry, decision.
    </p>
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th v-for="c in cols" :key="c.l" :class="c.num ? 'num' : ''">
              <button v-if="c.k" class="inline-flex items-center gap-1 hover:text-ink" :class="sort === c.k ? 'text-ink' : ''" @click="setSort(c.k)">
                {{ c.l === 'use' ? opts.useLabel : c.l }}
                <component :is="dir > 0 ? ArrowUp : ArrowDown" v-if="sort === c.k" :size="12" :stroke-width="1.5" />
              </button>
              <template v-else>{{ c.l === 'use' ? opts.useLabel : c.l }}</template>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in shown" :key="r.a.i" class="cursor-pointer hover:bg-raised/60" @click="openItem(r.a.i)">
            <td class="min-w-[220px] py-2">
              <div class="font-medium">{{ r.name }}</div>
              <div class="code">{{ r.a.i }}</div>
            </td>
            <td class="num text-ink-2">{{ r.unit }}</td>
            <td class="num">
              <div>{{ fmt(r.lt) }}</div>
              <div class="text-xs text-ink-3">{{ r.ltNote }}</div>
            </td>
            <td class="num font-medium">{{ fmt(r.st) }}</td>
            <td class="num">{{ r.use }}</td>
            <td class="num font-medium">{{ r.cov }}</td>
            <td class="num">{{ r.covInc }}</td>
            <td><StatusTags :item="r.a" /></td>
            <td class="whitespace-nowrap">
              <span v-if="r.abc" class="badge" :class="abcBadge(r.abc)">{{ r.abc }}</span>
              <div v-if="r.turn" class="text-xs text-ink-3">{{ r.turn }}</div>
            </td>
            <td class="num whitespace-nowrap">
              <span v-if="r.nonFood" class="text-ink-3">Non-food</span>
              <span v-else-if="r.exp" class="inline-flex items-center gap-2">
                <span class="inline-block h-1.5 w-10 overflow-hidden rounded-full bg-raised"><span class="block h-full" :class="bandBar(r.band)" :style="{ width: (r.fr || 0) * 100 + '%' }" /></span>{{ r.frText }}
              </span>
              <span v-else class="text-ink-3">No date</span>
            </td>
            <td class="num"><span v-if="r.exp" class="badge" :class="bandBadge(r.band)" :title="r.expLabel">{{ r.exp }}</span><template v-else>—</template></td>
            <td class="num whitespace-nowrap">
              <template v-if="r.poQ">
                <span class="font-medium">{{ fmt(r.poQ) }}</span> <span class="text-ink-3">({{ r.poN }} PO)</span>
                <div class="text-xs text-ink-3">{{ r.poC > 0 ? `With delivery plan: ${fmt(r.poC)}` : 'No delivery plan, outside cover' }}</div>
              </template>
              <template v-else>—</template>
            </td>
            <td class="num whitespace-nowrap">
              <template v-if="r.nd">
                {{ r.nd.d }} <span v-if="r.nd.late" class="badge badge-bad">Late</span>
                <div v-if="r.nd.planned" class="text-xs text-ink-3">
                  Updated by delivery plan<template v-if="r.nd.cov != null && isFinite(r.nd.cov)"> · covers {{ fmt(r.nd.cov) }} days</template>
                </div>
                <div v-else-if="r.nd.part" class="text-xs text-ink-3">Plan covers {{ r.nd.part.cov != null ? fmt(r.nd.part.cov) : '—' }} days only (under 30)</div>
              </template>
              <template v-else>—</template>
            </td>
            <td class="num">{{ r.age }}</td>
          </tr>
          <tr v-if="!rows.length"><td :colspan="cols.length" class="py-8 text-center text-ink-3">No matching items</td></tr>
        </tbody>
      </table>
    </div>
    <div v-if="rows.length > lim" class="mt-4 text-center">
      <button class="btn btn-quiet btn-sm" @click="lim += 150">Show more ({{ fmt(rows.length - lim) }})</button>
    </div>
  </div>
</template>
