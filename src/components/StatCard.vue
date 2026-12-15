<script setup lang="ts">
import { NumberTicker } from '@/components/ui/number-ticker';

defineProps<{ label: string; value: number | null; decimals?: number; unit?: string; detail?: string; tone?: 'good' | 'bad' }>();
</script>

<template>
  <div class="card card-pad flex min-h-[116px] flex-col">
    <p class="text-[13px] text-ink-2">{{ label }}</p>
    <p class="mt-2 text-[30px] leading-none font-medium tabular-nums">
      <template v-if="value == null">—</template>
      <template v-else>
        <NumberTicker :value="value" :decimal-places="decimals ?? 0" :duration="600" />
        <span v-if="unit" class="ml-1 text-base text-ink-2">{{ unit }}</span>
      </template>
    </p>
    <p v-if="detail" class="mt-auto pt-2 text-[13px]" :class="tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-ink-3'">{{ detail }}</p>
  </div>
</template>
