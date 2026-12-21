<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Search } from 'lucide-vue-next';
import { fmt } from '@/format';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';

// Usable stock by item, from the latest On Hand upload: every line the engine has (active, awaiting a decision,
// discontinued), with stock that is not usable by class.
type NU = 'def' | 'exp' | 'stg' | 'slow';
const NU_ORDER: NU[] = ['def', 'exp', 'stg', 'slow'];
const NU_SHORT: Record<NU, string> = { def: 'defective', exp: 'expired', stg: 'stage', slow: 'slow / held' };
const SUB_CLASS_LABEL: Record<NU, string> = { def: 'Defective', exp: 'Expired', slow: 'Slow / held', stg: 'Stage (staged for shipping)' };
interface L { w: string; i: string; n: string; u: string; cat: string; st: number; nu: (Partial<Record<NU, number>> & { subs?: Record<string, number> }) | null; k: 'act' | 'hold' | 'disc' }

const { engine, version } = useEngine();
const lines = computed<L[]>(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const tag = (k: L['k']) => (l: any) => ({ ...l, k });
  return [...E.LINES.map(tag('act')), ...E.HOLDL.map(tag('hold')), ...E.DISCL.map(tag('disc'))];
});
const WAREHOUSES = computed<string[]>(() => (version.value, engine.value ? engine.value.WH : []));
const CATEGORIES = computed<Record<string, string>>(() => {
  version.value;
  const E = engine.value;
  return E ? Object.fromEntries(Object.entries(E.CATN).map(([k, v]) => [k, en(v)])) : {};
});
const data = computed(() => (engine.value && lines.value.length ? true : null));

const q = ref('');
// The warehouse comes from the top bar (the artifact's warehouse scope).
const wh = computed<string>(() => (version.value, engine.value?.WHF ?? ''));
const cat = ref('');
const hideZero = ref(true);
const shown = ref(150);
watch([q, wh, cat, hideZero], () => (shown.value = 150));

const cats = computed(() => {
  const s = new Set(lines.value.map((l) => l.cat));
  return Object.keys(CATEGORIES.value).filter((c) => s.has(c)).concat([...s].filter((c) => !CATEGORIES.value[c]).sort());
});

interface Item { i: string; n: string; u: string; cat: string; st: number; nu: Partial<Record<NU, number>>; nuTotal: number; lines: L[]; where: number; k: L['k'] }

const items = computed<Item[]>(() => {
  const needle = q.value.trim().toLowerCase();
  const m = new Map<string, Item>();
  const E = engine.value;
  for (const l of lines.value) {
    if (wh.value && l.w !== wh.value) continue;
    if (cat.value && l.cat !== cat.value) continue;
    if (needle && !l.i.toLowerCase().includes(needle) && !l.n.toLowerCase().includes(needle)) continue;
    const it: Item = m.get(l.i) ?? { i: l.i, n: itemName(E, l.n), u: l.u, cat: l.cat, st: 0, nu: {}, nuTotal: 0, lines: [], where: 0, k: l.k };
    it.st += +l.st || 0;
    if (+l.st > 0) it.where++;
    for (const k of NU_ORDER) {
      const v = +(l.nu?.[k] ?? 0);
      if (!v) continue;
      it.nu[k] = (it.nu[k] ?? 0) + v;
      it.nuTotal += v;
    }
    it.lines.push(l);
    m.set(l.i, it);
  }
  return [...m.values()].sort((a, b) => a.i.localeCompare(b.i));
});
const visible = computed(() => items.value.filter((it) => !hideZero.value || it.st !== 0 || it.nuTotal !== 0));

const stats = computed(() => ({
  inStock: items.value.filter((it) => it.st > 0).length,
  out: items.value.filter((it) => it.st <= 0).length,
  held: items.value.filter((it) => it.nuTotal > 0).length,
}));

const nuText = (nu: Item['nu']) =>
  NU_ORDER.filter((k) => nu[k])
    .map((k) => `${fmt(nu[k], 0)} ${NU_SHORT[k]}`)
    .join(' · ');

// ---------- item detail ----------
const open = ref<Item | null>(null);
const detail = computed(() => {
  version.value;
  const it = open.value;
  const E = engine.value;
  if (!it || !E) return [];
  // Subinventories from the On Hand upload; all warehouses, whatever the filter, so the team sees the whole item.
  const oh = new Map<string, any>(((E.store.up?.oh?.rows ?? []) as any[]).filter((r) => r[1] === it.i).map((r) => [r[0], r]));
  return lines.value
    .filter((l) => l.i === it.i)
    .sort((a, b) => WAREHOUSES.value.indexOf(a.w) - WAREHOUSES.value.indexOf(b.w))
    .map((l) => {
      const r = oh.get(l.w);
      const subs: Record<string, number> = { ...(r?.[2] ? { '': r[2] } : {}), ...(r?.[5] ?? {}) };
      return {
        ...l,
        subs: Object.entries(subs)
          .map(([sub, qty]) => ({ sub: sub || 'No subinventory', qty: +qty, cls: E.subClass(l.w, sub, l.i) as NU | 'main' }))
          .sort((a, b) => a.sub.localeCompare(b.sub)),
      };
    });
});
const detailTotal = computed(() => detail.value.reduce((s, l) => s + l.st, 0));
</script>

<template>

  <div class="mb-6 grid gap-4 sm:grid-cols-3">
    <StatCard label="Items in stock" :value="data ? stats.inStock : null" detail="Usable stock above zero" />
    <StatCard label="Items out of stock" :value="data ? stats.out : null" detail="No usable stock in the warehouses shown" :tone="stats.out ? 'bad' : undefined" />
    <StatCard label="Items with stock not usable" :value="data ? stats.held : null" detail="Defective, expired or staged for shipping" />
  </div>

  <div class="card min-w-0">
    <div class="flex flex-wrap items-center gap-3 border-b border-line p-4">
      <label class="relative min-w-[220px] flex-1">
        <span class="sr-only">Search</span>
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="q" class="input pl-9" type="search" placeholder="Search code or name" />
      </label>
      <label class="sr-only" for="inv-cat">Category</label>
      <select id="inv-cat" v-model="cat" class="input w-auto min-w-[180px]">
        <option value="">All categories</option>
        <option v-for="c in cats" :key="c" :value="c">{{ CATEGORIES[c] ?? c }}</option>
      </select>
      <label class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="hideZero" type="checkbox" class="h-4 w-4 accent-ink" />Hide items with no stock</label>
    </div>

    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Item</th>
            <th class="num">Usable</th>
            <th class="hidden md:table-cell">Unit</th>
            <th>Not usable</th>
            <th v-if="!wh" class="num hidden md:table-cell">Warehouses</th>
            <th class="hidden lg:table-cell">State</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="it in visible.slice(0, shown)" :key="it.i" class="cursor-pointer transition-colors hover:bg-raised/60" @click="open = it">
            <td class="code whitespace-nowrap">{{ it.i }}</td>
            <td class="min-w-[220px]">
              <button class="text-left hover:text-good focus-visible:outline-2 focus-visible:outline-teal" @click.stop="open = it">{{ it.n }}</button>
            </td>
            <td class="num whitespace-nowrap font-medium" :class="it.st < 0 ? 'text-bad' : it.st === 0 ? 'text-ink-3' : ''">{{ fmt(it.st, it.st % 1 ? 2 : 0) }}</td>
            <td class="hidden text-[13px] text-ink-3 md:table-cell">{{ it.u }}</td>
            <td class="text-[13px] whitespace-nowrap text-ink-2">{{ nuText(it.nu) }}</td>
            <td v-if="!wh" class="num hidden text-ink-2 md:table-cell">{{ it.where || '' }}</td>
            <td class="hidden text-[13px] text-ink-3 lg:table-cell">{{ it.k === 'hold' ? 'Awaiting a decision (idle)' : it.k === 'disc' ? 'Discontinued' : '' }}</td>
          </tr>
          <tr v-if="data && !visible.length">
            <td colspan="7" class="py-8 text-center text-ink-3">No items match</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="visible.length" class="flex h-12 items-center justify-between border-t border-line px-4 text-[13px] text-ink-3">
      <span class="tabular-nums">{{ fmt(Math.min(shown, visible.length)) }} of {{ fmt(visible.length) }} items</span>
      <button v-if="shown < visible.length" class="text-good hover:text-ink" @click="shown += 300">Show more</button>
    </div>
  </div>

  <Modal v-if="open" :title="open.n" wide @close="open = null">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
      <p class="text-[13px] text-ink-3"><span class="code">{{ open.i }}</span> · {{ CATEGORIES[open.cat] ?? open.cat }} · {{ open.u }}</p>
      <button v-if="open.k === 'act'" class="btn btn-quiet btn-sm" @click="openItem(open.i); open = null">Open item card</button>
    </div>
    <table class="table">
      <thead>
        <tr><th>Warehouse</th><th>Subinventory</th><th class="num">Quantity</th></tr>
      </thead>
      <tbody>
        <template v-for="l in detail" :key="l.w">
          <tr>
            <td class="font-medium">{{ l.w }}</td>
            <td class="text-[13px] text-ink-3">Usable</td>
            <td class="num font-medium" :class="l.st < 0 ? 'text-bad' : ''">{{ fmt(l.st, l.st % 1 ? 2 : 0) }}</td>
          </tr>
          <tr v-for="s in l.subs" :key="s.sub" class="text-ink-2">
            <td></td>
            <td class="text-[13px]">
              <span class="code">{{ s.sub }}</span>
              <span v-if="s.cls !== 'main'" class="ml-2 badge" :class="s.cls === 'stg' ? 'badge-tan' : 'badge-bad'">{{ SUB_CLASS_LABEL[s.cls] }}</span>
            </td>
            <td class="num text-[13px]">{{ fmt(s.qty, s.qty % 1 ? 2 : 0) }}</td>
          </tr>
          <tr v-if="!l.subs.length" class="text-ink-3"><td></td><td class="text-[13px]" colspan="2">Not in the On Hand report</td></tr>
        </template>
      </tbody>
      <tfoot>
        <tr><td class="h-11 px-3 font-medium">Usable, all warehouses</td><td></td><td class="num h-11 px-3 font-medium">{{ fmt(detailTotal, detailTotal % 1 ? 2 : 0) }}</td></tr>
      </tfoot>
    </table>
  </Modal>
</template>
