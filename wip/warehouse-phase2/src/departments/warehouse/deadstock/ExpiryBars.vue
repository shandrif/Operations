<script setup lang="ts">
import { computed } from 'vue';
import { fmt } from '@/format';
import type { Bucket } from './types';

// Value at risk by days to expiry, as quiet horizontal bars. Expired stock is the one bar in red.
const props = defineProps<{ buckets: Bucket[] }>();

const top = computed(() => Math.max(1, ...props.buckets.map((b) => b.value ?? 0)));
const total = computed(() => props.buckets.reduce((a, b) => a + (b.value ?? 0), 0));
const expired = (b: Bucket) => b.to_days != null && b.to_days <= 0;
const days = (b: Bucket) =>
  b.from_days == null && b.to_days == null
    ? ''
    : expired(b)
      ? 'Past expiry'
      : b.to_days == null || b.to_days >= 99999
        ? `From day ${b.from_days}`
        : `Day ${b.from_days ?? 0} to ${b.to_days}`;
</script>

<template>
  <ul class="space-y-3" aria-label="Value at risk by expiry">
    <li v-for="b in buckets" :key="b.id" class="grid grid-cols-[132px_1fr_120px] items-center gap-4">
      <div>
        <p class="text-sm font-medium">{{ b.label }}</p>
        <p class="text-xs text-ink-3">{{ days(b) }}</p>
      </div>
      <div class="h-6 rounded-md bg-raised">
        <div
          class="h-6 rounded-md transition-[width] duration-700 ease-out"
          :class="expired(b) ? 'bg-bad' : 'bg-teal'"
          :style="{ width: `${Math.max(((b.value ?? 0) / top) * 100, b.value ? 0.5 : 0)}%` }"
        />
      </div>
      <p class="text-right text-sm tabular-nums">
        {{ fmt(b.value) }}
        <span class="ml-1 text-xs text-ink-3">{{ total && b.value != null ? `${Math.round((b.value / total) * 100)}%` : '' }}</span>
      </p>
    </li>
  </ul>
</template>
