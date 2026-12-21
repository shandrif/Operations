<script setup lang="ts">
import { computed, ref } from 'vue';
import { Coffee, Search } from 'lucide-vue-next';
import { fmt } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import { MUG_COLS, type MugRow } from '../../../worker/inventory-calc';
import StockBar from './StockBar.vue';
import { englishName, useStock } from './stock';

// The daily mug report: usable stock by region, Riyadh being its three warehouses.
const { data, error } = useStock(true);
const q = ref('');
const hideZero = ref(false);

const groups = computed(() => {
  const needle = q.value.trim().toLowerCase();
  return (data.value?.mugs.groups ?? [])
    .map((g) => {
      const rows = g.rows.filter(
        (r) => (!hideZero.value || r.t !== 0) && (!needle || r.i.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle) || r.sys.toLowerCase().includes(needle)),
      );
      const cols: Record<string, number> = {};
      for (const r of rows) for (const [k, v] of Object.entries(r.q)) cols[k] = (cols[k] ?? 0) + v;
      return { ...g, rows, cols, total: rows.reduce((s, r) => s + r.t, 0) };
    })
    .filter((g) => g.rows.length);
});

const zoom = ref<MugRow | null>(null);
const img = (f: string) => `/mugs/${f}`;
</script>

<template>
  <ErrorBox :error="error" />
  <StockBar />

  <div v-if="data" class="card card-pad mb-6 flex flex-wrap items-end gap-x-10 gap-y-4">
    <div>
      <p class="text-[13px] text-ink-2">Mugs in stock</p>
      <p class="mt-2 text-[30px] leading-none font-medium tabular-nums"><NumberTicker :value="data.mugs.total" :decimal-places="0" :duration="600" /></p>
      <p class="mt-2 text-[13px] text-ink-3">Usable stock of the mugs in the daily report</p>
    </div>
    <dl class="flex flex-wrap gap-x-8 gap-y-3">
      <div v-for="[k, label] in MUG_COLS" :key="k">
        <dt class="text-[13px] text-ink-3">{{ label }}</dt>
        <dd class="mt-1 font-medium tabular-nums">{{ fmt(data.mugs.cols[k] ?? 0) }}</dd>
      </div>
    </dl>
  </div>

  <div class="mb-4 flex flex-wrap items-center gap-3">
    <label class="relative min-w-[220px] max-w-sm flex-1">
      <span class="sr-only">Search</span>
      <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
      <input v-model="q" class="input pl-9" type="search" placeholder="Search mug or code" />
    </label>
    <label class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="hideZero" type="checkbox" class="h-4 w-4 accent-ink" />Hide mugs with no stock</label>
  </div>

  <section v-for="g in groups" :key="g.key" class="card mb-6 min-w-0">
    <div class="flex items-baseline justify-between gap-3 border-b border-line px-5 py-4">
      <h2 class="text-[17px] font-semibold">{{ g.label }}</h2>
      <p class="text-[13px] text-ink-3 tabular-nums">{{ g.rows.length }} mugs · {{ fmt(g.total) }} in stock</p>
    </div>
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr>
            <th class="w-16"><span class="sr-only">Picture</span></th>
            <th>Mug</th>
            <th v-for="[k, label] in MUG_COLS" :key="k" class="num">{{ label }}</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in g.rows" :key="r.i">
            <td class="py-2">
              <button
                v-if="r.img"
                class="block h-12 w-12 overflow-hidden rounded-lg border border-line bg-raised focus-visible:outline-2 focus-visible:outline-teal"
                :aria-label="`Larger picture of ${r.name}`"
                @click="zoom = r"
              >
                <img :src="img(r.img)" :alt="r.name" loading="lazy" class="h-full w-full object-cover" />
              </button>
              <span v-else class="grid h-12 w-12 place-items-center rounded-lg bg-raised text-ink-3" title="No picture"><Coffee :size="16" :stroke-width="1.5" /></span>
            </td>
            <td class="min-w-[220px]">
              <p>{{ englishName(r.name) }}</p>
              <p class="text-[13px] text-ink-3">
                <span class="code">{{ r.i }}</span>
                <template v-if="r.sys && englishName(r.sys) !== englishName(r.name)"> · {{ englishName(r.sys) }}</template>
              </p>
              <span v-if="r.link === 1" class="badge badge-tan mt-1" :title="`Linked by a guess from “${r.name}” in the mug report; the team to confirm`">Link to confirm</span>
              <span v-else-if="r.link === 2" class="badge mt-1" title="Picture of the base design of the same mug">Base-design picture</span>
            </td>
            <td v-for="[k] in MUG_COLS" :key="k" class="num" :class="(r.q[k] ?? 0) === 0 ? 'text-ink-3' : (r.q[k] ?? 0) < 0 ? 'text-bad' : ''">{{ fmt(r.q[k] ?? 0) }}</td>
            <td class="num font-medium" :class="r.t === 0 ? 'text-ink-3' : r.t < 0 ? 'text-bad' : ''">{{ fmt(r.t) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="bg-raised/50">
            <td></td>
            <td class="h-11 px-3 font-medium">{{ g.key === 'oth' ? 'Total, not in the grand total' : 'Subtotal' }}</td>
            <td v-for="[k] in MUG_COLS" :key="k" class="num h-11 px-3 font-medium">{{ fmt(g.cols[k] ?? 0) }}</td>
            <td class="num h-11 px-3 font-medium">{{ fmt(g.total) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
  <p v-if="data && !groups.length" class="py-8 text-center text-ink-3">No mugs match</p>

  <Modal v-if="zoom" :title="englishName(zoom.name)" @close="zoom = null">
    <img :src="img(zoom.img!)" :alt="zoom.name" class="mx-auto max-h-[60vh] rounded-xl" />
    <p class="mt-3 text-center text-[13px] text-ink-3"><span class="code">{{ zoom.i }}</span> · {{ fmt(zoom.t) }} in stock</p>
  </Modal>
</template>
