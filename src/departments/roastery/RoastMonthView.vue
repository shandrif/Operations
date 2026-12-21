<script setup lang="ts">
// A month from its sheet: the totals the sheet works out (espresso, drip, ALL ROASTED, OVER ALL ...), then every day
// with the sheet's TOTAL BATCHES, TOTAL ROASTED, TOTAL GREEN and % rows under the columns. Click a day to open it.
import { computed } from 'vue';
import { addr, type SheetData, type Val } from '../../../worker/sheet';
import { showNum, valueOf, type Layout } from '../../../worker/roast-sheet';

const props = defineProps<{ data: SheetData; layout: Layout; values: Map<string, Val> }>();
const emit = defineEmits<{ 'open-day': [date: string] }>();

const v = (col: number, row: number) => valueOf(props.data, props.values, addr(col, row));
const figure = (cell: string, percent: boolean) => {
  const x = valueOf(props.data, props.values, cell);
  const s = showNum(typeof x === 'number' && percent ? Math.round(x * 100) / 100 : x);
  return s && percent && typeof x === 'number' ? `${s}%` : s || '—';
};
const cards = computed(() => props.layout.lines.map((l) => ({ main: l.figures[0], rest: l.figures.slice(1) })));
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const isNum = (kind: string) => kind !== 'note';
</script>

<template>
  <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-5">
    <div v-for="c in cards" :key="c.main.cell" class="card card-pad flex min-h-[104px] flex-col">
      <p class="text-[13px] text-ink-2">{{ c.main.label }}</p>
      <p class="mt-2 text-[26px] leading-none font-medium tabular-nums">{{ figure(c.main.cell, c.main.percent) }}</p>
      <p v-for="f in c.rest" :key="f.cell" class="mt-auto pt-2 text-[13px] text-ink-3">{{ f.label }}: <span class="text-ink-2 tabular-nums">{{ figure(f.cell, f.percent) }}</span></p>
    </div>
  </div>

  <section class="card relative overflow-x-auto">
    <table class="table text-[13px]">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 bg-card">Date</th>
          <th v-for="c in layout.cols" :key="c.col" class="!whitespace-normal align-bottom leading-tight" :class="isNum(c.kind) ? 'num min-w-[72px]' : 'min-w-[120px]'">{{ c.label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="d in layout.days" :key="d.row" class="cursor-pointer hover:bg-raised" @click="emit('open-day', d.date)">
          <td class="sticky left-0 z-10 bg-card whitespace-nowrap">{{ dayLabel(d.date) }}</td>
          <td v-for="c in layout.cols" :key="c.col" :class="[isNum(c.kind) ? 'num' : 'text-ink-2', c.kind === 'roasted' || c.kind === 'green' ? 'font-medium' : '', v(c.col, d.row) === 0 ? 'text-ink-3' : '']">{{ showNum(v(c.col, d.row)) }}</td>
        </tr>
      </tbody>
      <tfoot>
        <tr v-for="t in layout.table" :key="t.row" class="border-t border-line-strong bg-raised/50">
          <th class="sticky left-0 z-10 bg-raised text-left">{{ t.label }}</th>
          <td v-for="c in layout.cols" :key="c.col" class="num font-medium">{{ showNum(v(c.col, t.row)) }}</td>
        </tr>
      </tfoot>
    </table>
  </section>
  <p class="mt-3 text-[13px] text-ink-3">Every figure is worked out with this month's formulas from the PRODUCTION UPDATES sheet. Click a day to open it.</p>
</template>
