<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Download, Search, X } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';
import StatusTags from './StatusTags.vue';

// The artifact's Stock tab (renderStock): one card per list (CARDS), each split into parts (specOf); a card or part
// picks the table below, which shows that card's columns (COLS) in its default order (or by priority, pts).
const { engine, version } = useEngine();

const E0: any = engine.value; // filters another screen set on the engine before opening this one
const card = ref<string>(E0?.PD.card ?? 'so');
const seg = ref<string | null>(E0?.PD.seg ?? null);
const cat = ref('');
const q = ref('');
const sort = ref<[string, number] | null>(null);
const shown = ref(150);
watch([card, seg, cat, q, sort], () => (shown.value = 150));

// Artifact part colours (var(--c-*)) in the app's tones.
const TONE: Record<string, string> = { so: 'bg-bad', ov: 'bg-tan', near: 'bg-tan', fc: 'bg-[#C2564A]/60', ok: 'bg-good', red: 'bg-teal', slow: 'bg-ink-3', slow2: 'bg-ink-3/60', new: 'bg-teal', none: 'bg-line-strong', full: 'bg-ink' };
const toneOf = (c: string) => TONE[(c.match(/--c-([a-z0-9]+)/) || [])[1] ?? ''] ?? 'bg-ink-3';

const base = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const needle = q.value.toLowerCase();
  return E.scopeItems().filter((a: any) => (!cat.value || a.cat === cat.value) && (!needle || (a.n || '').toLowerCase().includes(needle) || a.i.toLowerCase().includes(needle)));
});

const cards = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const T = E.scopeItems().length || 1;
  return Object.entries(E.CARDS as Record<string, any>).map(([k, c]) => {
    const R = base.value.filter(c.f);
    const parts = E.specOf(k).parts.map((p: any) => ({ key: p[0] as string, label: en(p[1]), tone: toneOf(p[2]), n: R.filter(p[3]).length }));
    const max = Math.max(1, ...parts.map((p: any) => p.n));
    return { k, title: en(c.t), n: R.length, sub: k === 'all' ? 'items monitored' : `${fmt((R.length / T) * 100)}% of items`, axis: E.specOf(k).ax as string, parts, max };
  });
});

const cats = computed(() => {
  version.value;
  const E = engine.value;
  return E ? [...new Set(E.ITEMS.map((a: any) => a.cat).filter(Boolean))].sort() as string[] : [];
});

const focus = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const C = E.CARDS[card.value];
  let rows = base.value.filter(C.f);
  const SG = E.partOf(card.value, seg.value);
  if (SG) rows = rows.filter(SG[3]);
  const [sk, sd] = sort.value || C.def;
  const col = sk === 'pri' ? { k: (a: any) => E.pts(a) } : E.COLS[sk];
  rows.sort((x: any, y: any) => {
    const p = col.k(x), r = col.k(y);
    return (p > r ? 1 : p < r ? -1 : 0) * sd;
  });
  const cols = (C.cols as string[]).map((c) => ({ key: c, h: en(E.COLS[c].h), n: !!E.COLS[c].n }));
  return { title: en(C.t), rule: C.rule ? (C.rule() as string) : '', seg: SG ? en(SG[1]) : '', rows, cols, sk, sd };
});

function pickCard(k: string) {
  card.value = k;
  seg.value = null;
  sort.value = null;
}
function pickSeg(k: string, s: string) {
  if (card.value === k && seg.value === s) seg.value = null;
  else {
    card.value = k;
    seg.value = s;
  }
  sort.value = null;
}
function sortBy(s: string) {
  const [k0, d0] = sort.value || engine.value!.CARDS[card.value].def;
  sort.value = [s, k0 === s ? -d0 : s === 'item' ? 1 : -1];
}

// The artifact's cell text (COLS[c].v), without its markup.
const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const plain = (h: unknown) => String(h ?? '').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m]).trim();
function cell(c: string, a: any) {
  return plain(engine.value!.COLS[c].v(a));
}
function hdev(a: any) {
  const E = engine.value!;
  const d = E.hDev(a);
  if (d == null) return null;
  const big = Math.abs(d) * 100 > E.TH().dev;
  return { text: `${d > 0 ? '+' : ''}${fmt(d * 100)}%`, cls: big ? (d > 0 ? 'badge-bad' : 'badge-tan') : '' };
}

const scopeNote = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return '';
  return E.WHF
    ? `Warehouse: ${E.whn(E.WHF)}. The list and figures (stock, issues, incoming, cover, status) are for this warehouse only. The item card shows its figures across all warehouses.`
    : 'All figures are for the item as a whole: stock, issues and incoming of all warehouses combined. Pick a warehouse above to see only its items and figures. Click any item to open its card.';
});

async function download() {
  const E = engine.value!;
  const f = focus.value!;
  const C = E.CARDS[card.value];
  const val = (c: string, a: any) => {
    const col = E.COLS[c];
    if (col.x) return col.x(a);
    const v = col.k(a);
    return v === 1e9 ? 'inf' : typeof v === 'number' ? Math.round(v * 100) / 100 : v;
  };
  await exportWorkbook(`Stock ${f.title}`, `Stock on ${E.SNAPD()}`, [
    {
      name: f.title,
      columns: [{ header: 'Code', value: (a: any) => a.i }, ...(C.cols as string[]).map((c) => ({ header: en(E.COLS[c].h), value: (a: any) => val(c, a) }))],
      rows: f.rows,
    },
  ]);
}
</script>

<template>
  <p v-if="engine" class="mb-4 max-w-3xl text-[13px] text-ink-2">{{ scopeNote }}</p>

  <div class="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    <div v-for="c in cards" :key="c.k" class="card flex flex-col p-4" :class="card === c.k ? 'border-ink/40 ring-1 ring-ink/20' : ''">
      <button class="text-left focus-visible:outline-2 focus-visible:outline-teal" @click="pickCard(c.k)">
        <span class="block text-[13px] text-ink-2">{{ c.title }}</span>
        <span class="mt-1 block text-[26px] leading-tight font-medium tabular-nums">{{ fmt(c.n) }}</span>
        <span class="block text-[13px] text-ink-3">{{ c.sub }}</span>
      </button>
      <ul class="mt-3 space-y-0.5">
        <li v-for="p in c.parts" :key="p.key">
          <button
            class="grid w-full grid-cols-[minmax(0,1fr)_56px_36px] items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] hover:bg-raised"
            :class="card === c.k && seg === p.key ? 'bg-raised font-medium' : ''"
            @click="pickSeg(c.k, p.key)"
          >
            <span class="truncate text-ink-2">{{ p.label }}</span>
            <span class="h-1.5 rounded-full bg-raised"><span class="block h-1.5 rounded-full" :class="p.tone" :style="{ width: (p.n / c.max) * 100 + '%' }" /></span>
            <span class="text-right tabular-nums">{{ fmt(p.n) }}</span>
          </button>
        </li>
      </ul>
      <p class="mt-auto pt-2 text-xs text-ink-3">{{ c.axis }}</p>
    </div>
  </div>

  <section v-if="focus" class="card min-w-0">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
      <h2 class="flex flex-wrap items-center gap-2 text-[17px] font-semibold">
        {{ focus.title }} <span class="font-normal text-ink-3 tabular-nums">{{ fmt(focus.rows.length) }}</span>
        <button v-if="focus.seg" class="badge gap-1 hover:bg-line" @click="seg = null">{{ focus.seg }}<X :size="12" :stroke-width="1.5" /><span class="sr-only">Clear</span></button>
      </h2>
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative min-w-[200px] flex-1">
          <span class="sr-only">Search</span>
          <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input v-model="q" class="input pl-9" type="search" placeholder="Search name or code" />
        </label>
        <label class="sr-only" for="st-cat">Category</label>
        <select id="st-cat" v-model="cat" class="input w-auto">
          <option value="">All categories</option>
          <option v-for="c in cats" :key="c" :value="c">{{ c }}</option>
        </select>
        <button class="btn btn-quiet btn-sm gap-2" @click="download"><Download :size="14" :stroke-width="1.5" />Excel</button>
      </div>
    </div>
    <p v-if="focus.rule" class="border-b border-line px-5 py-3 text-[13px] text-ink-2">{{ focus.rule }}</p>
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th v-for="c in focus.cols" :key="c.key" :class="c.n ? 'num' : ''">
              <button class="inline-flex items-center gap-1 hover:text-ink" :class="focus.sk === c.key ? 'text-ink' : ''" @click="sortBy(c.key)">
                {{ c.h }}
                <template v-if="focus.sk === c.key"><ArrowDown v-if="focus.sd < 0" :size="12" :stroke-width="1.5" /><ArrowUp v-else :size="12" :stroke-width="1.5" /></template>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in focus.rows.slice(0, shown)" :key="a.i" class="cursor-pointer transition-colors hover:bg-raised/60" @click="openItem(a.i)">
            <td v-for="c in focus.cols" :key="c.key" :class="c.n ? 'num whitespace-nowrap' : ''">
              <div v-if="c.key === 'item'" class="min-w-[220px]">
                <p>{{ itemName(engine!, a.n) }}</p>
                <p class="code">{{ a.i }}</p>
              </div>
              <StatusTags v-else-if="c.key === 'status'" :item="a" />
              <template v-else-if="c.key === 'hdev'">
                <span v-if="hdev(a)" class="badge" :class="hdev(a)!.cls">{{ hdev(a)!.text }}</span><template v-else>—</template>
              </template>
              <span v-else-if="c.key === 'ntcq'" :class="cell(c.key, a) !== '—' ? 'badge badge-good' : ''">{{ cell(c.key, a) }}</span>
              <span v-else class="whitespace-pre-line">{{ cell(c.key, a) }}</span>
            </td>
          </tr>
          <tr v-if="!focus.rows.length">
            <td :colspan="focus.cols.length" class="py-8 text-center text-ink-3">No items match these filters</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="focus.rows.length" class="flex h-12 items-center justify-between border-t border-line px-4 text-[13px] text-ink-3">
      <span class="tabular-nums">{{ fmt(Math.min(shown, focus.rows.length)) }} of {{ fmt(focus.rows.length) }} items</span>
      <button v-if="shown < focus.rows.length" class="text-good hover:text-ink" @click="shown += 150">Show more</button>
    </div>
  </section>
</template>
