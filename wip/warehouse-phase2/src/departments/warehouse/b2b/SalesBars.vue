<script setup lang="ts">
import { computed, ref } from 'vue';
import { MONTHS, cell, short } from './types';

// Monthly net sales as quiet bars; hovering a month reads out its figure. Blank months have no bar.
const props = defineProps<{ values: (number | null)[]; highlight?: number | null }>();

const W = 720;
const H = 220;
const pad = { t: 12, r: 8, b: 26, l: 44 };
const top = computed(() => {
  const m = Math.max(1, ...props.values.map((v) => v ?? 0));
  const mag = 10 ** Math.floor(Math.log10(m));
  return Math.ceil(m / (mag / 2)) * (mag / 2);
});
const ticks = computed(() => [0, 0.5, 1].map((f) => top.value * f));
const slot = (W - pad.l - pad.r) / 12;
const x = (i: number) => pad.l + i * slot + slot * 0.18;
const bw = slot * 0.64;
const y = (v: number) => pad.t + (1 - Math.max(0, v) / top.value) * (H - pad.t - pad.b);
const hover = ref<number | null>(null);
const shown = computed(() => hover.value ?? props.highlight ?? null);
</script>

<template>
  <div>
    <p class="mb-2 h-5 text-[13px] text-ink-2 tabular-nums">
      <template v-if="shown != null && values[shown] != null">{{ MONTHS[shown] }} · SAR {{ cell(values[shown]) }}</template>
    </p>
    <svg :viewBox="`0 0 ${W} ${H}`" class="w-full" role="img" aria-label="Net sales by month" @mouseleave="hover = null">
      <g v-for="t in ticks" :key="t">
        <line :x1="pad.l" :x2="W - pad.r" :y1="y(t)" :y2="y(t)" stroke="currentColor" class="text-line" />
        <text :x="pad.l - 8" :y="y(t) + 4" text-anchor="end" class="fill-ink-3 font-mono text-[11px]">{{ short(t) }}</text>
      </g>
      <g v-for="(m, i) in MONTHS" :key="m" @mouseenter="hover = i">
        <rect :x="pad.l + i * slot" :y="pad.t" :width="slot" :height="H - pad.t - pad.b" fill="transparent" />
        <rect
          v-if="values[i] != null && values[i]! > 0"
          :x="x(i)"
          :y="y(values[i]!)"
          :width="bw"
          :height="y(0) - y(values[i]!)"
          rx="3"
          :class="shown === i ? 'fill-good' : 'fill-teal'"
        />
        <text :x="x(i) + bw / 2" :y="H - 8" text-anchor="middle" class="fill-ink-3 font-mono text-[11px]">{{ m }}</text>
      </g>
    </svg>
  </div>
</template>
