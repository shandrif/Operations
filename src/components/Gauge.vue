<script setup lang="ts">
// Days on hand as a ring: full at 30 days (one month of target), red under the low-stock line.
import { onMounted, ref, watch } from 'vue';
import { AnimatedCircularProgressBar } from '@/components/ui/animated-circular-progressbar';
import { fmt } from '@/format';

const props = withDefaults(defineProps<{ days: number | null; low?: number; size?: 'sm' | 'lg' }>(), { low: 7, size: 'lg' });

// Start empty and fill once mounted, so the ring draws in when the page opens.
const shown = ref(0);
const target = () => Math.min(Math.max(props.days ?? 0, 0), 30);
onMounted(() => requestAnimationFrame(() => (shown.value = target())));
watch(() => props.days, () => (shown.value = target()));
</script>

<template>
  <div class="relative shrink-0" :class="size === 'lg' ? 'size-24' : 'size-12'">
    <AnimatedCircularProgressBar
      class="size-full"
      :value="shown"
      :max="30"
      :show-percentage="false"
      :circle-stroke-width="size === 'lg' ? 9 : 11"
      :duration="0.9"
      :gauge-primary-color="days == null ? 'transparent' : days < low ? 'var(--color-bad)' : 'var(--color-good)'"
      gauge-secondary-color="var(--color-good-soft)"
    />
    <span
      class="absolute inset-0 grid place-items-center font-semibold tabular-nums"
      :class="[size === 'lg' ? 'text-[17px]' : 'text-[11px]', days != null && days < low ? 'text-bad' : 'text-ink']"
    >
      {{ days == null ? '—' : size === 'lg' ? `${fmt(days, days < 10 ? 1 : 0)} d` : fmt(days, 0) }}
    </span>
  </div>
</template>
