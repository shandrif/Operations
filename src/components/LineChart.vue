<script setup lang="ts">
import { computed, ref } from 'vue';
import { useElementSize } from '@vueuse/core';

// A quiet weekly chart: one accent line (the series that matters) and one muted comparison line.
const props = defineProps<{
  labels: string[];
  main: (number | null)[];
  compare?: (number | null)[];
  mainLabel: string;
  compareLabel?: string;
  unit?: string;
  decimals?: number; // in the hover figures, 1 unless given
  height?: number;
  fluid?: boolean; // fill the card's width at this height, instead of keeping the 720-wide shape
}>();

const box = ref<HTMLElement | null>(null);
const { width } = useElementSize(box);
const W = computed(() => (props.fluid && width.value ? width.value : 720));
const H = computed(() => props.height ?? 280);
const pad = { t: 16, r: 16, b: 28, l: 40 };
const max = computed(() => {
  const all = [...props.main, ...(props.compare ?? [])].filter((v): v is number => v != null);
  const m = Math.max(1, ...all);
  const step = m > 40 ? 20 : m > 20 ? 10 : 5;
  return Math.ceil(m / step) * step;
});
const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max.value * f)));
const x = (i: number) => pad.l + (i * (W.value - pad.l - pad.r)) / Math.max(1, props.labels.length - 1);
const y = (v: number) => pad.t + (1 - v / max.value) * (H.value - pad.t - pad.b);

function path(values: (number | null)[]) {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) return (pen = false);
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  return d;
}
const area = computed(() => {
  const pts = props.main.map((v, i) => [x(i), y(v ?? 0)]);
  if (!pts.length) return '';
  return `M${pts[0][0]},${y(0)} ` + pts.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(' ') + ` L${pts[pts.length - 1][0]},${y(0)} Z`;
});

const hover = ref<number | null>(null);
function onMove(e: MouseEvent) {
  const svg = e.currentTarget as SVGSVGElement;
  const r = svg.getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width) * W.value;
  const i = Math.round(((px - pad.l) / (W.value - pad.l - pad.r)) * (props.labels.length - 1));
  hover.value = i >= 0 && i < props.labels.length ? i : null;
}
const fmt = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(props.decimals ?? 1)}${props.unit ? ' ' + props.unit : ''}`);
const every = computed(() => Math.ceil(props.labels.length / 7));
</script>

<template>
  <div ref="box">
    <div class="mb-3 flex flex-wrap items-center gap-4 text-[13px] text-ink-2">
      <span class="flex items-center gap-2"><span class="h-0.5 w-4 rounded-full bg-good" />{{ mainLabel }}</span>
      <span v-if="compare" class="flex items-center gap-2"><span class="h-0 w-4 border-t border-dashed border-ink-3" />{{ compareLabel }}</span>
      <span v-if="hover != null" class="ml-auto rounded-full bg-good-soft px-2.5 py-0.5 font-mono text-xs text-good">
        {{ labels[hover] }} · {{ fmt(main[hover]) }}<template v-if="compare"> · {{ fmt(compare[hover]) }}</template>
      </span>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" class="w-full overflow-visible" :style="{ maxHeight: H + 'px' }" role="img" :aria-label="mainLabel" @mousemove="onMove" @mouseleave="hover = null">
      <g v-for="t in ticks" :key="t">
        <line :x1="pad.l" :x2="W - pad.r" :y1="y(t)" :y2="y(t)" stroke="currentColor" class="text-line" />
        <text :x="pad.l - 8" :y="y(t) + 4" text-anchor="end" class="fill-ink-3 font-mono text-[11px]">{{ t }}</text>
      </g>
      <template v-for="(l, i) in labels" :key="l">
        <text v-if="i % every === 0 || i === labels.length - 1" :x="x(i)" :y="H - 8" text-anchor="middle" class="fill-ink-3 font-mono text-[11px]">{{ l }}</text>
      </template>
      <path :d="area" class="fill-good/10" />
      <path v-if="compare" :d="path(compare)" fill="none" stroke-dasharray="4 4" stroke-width="1.5" class="stroke-ink-3" />
      <path :d="path(main)" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pathLength="1" class="draw stroke-good" />
      <circle v-if="main.length && main[main.length - 1] != null" :cx="x(main.length - 1)" :cy="y(main[main.length - 1]!)" r="4" class="fill-good" />
      <line v-if="hover != null" :x1="x(hover)" :x2="x(hover)" :y1="pad.t" :y2="H - pad.b" class="stroke-line-strong" />
      <circle v-if="hover != null && main[hover] != null" :cx="x(hover)" :cy="y(main[hover]!)" r="4" class="fill-card stroke-good" stroke-width="2" />
    </svg>
  </div>
</template>

<style scoped>
/* The line draws in once when the chart first appears */
.draw { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 1.1s var(--ease-hm) 0.15s forwards; }
@keyframes draw { to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: reduce) { .draw { animation: none; stroke-dashoffset: 0; } }
</style>
