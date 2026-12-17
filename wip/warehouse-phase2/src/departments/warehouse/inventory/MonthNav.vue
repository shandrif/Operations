<script setup lang="ts">
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { fmtMonth } from '@/format';

// Steps through the months that have a count saved; the month shown may be one without (e.g. just deleted).
const props = defineProps<{ month: string; months: string[] }>();
const emit = defineEmits<{ go: [month: string] }>();
const prev = computed(() => [...props.months].reverse().find((m) => m < props.month) ?? null);
const next = computed(() => props.months.find((m) => m > props.month) ?? null);
</script>

<template>
  <div class="flex items-center gap-2">
    <button class="btn btn-quiet btn-sm" aria-label="Previous count" :disabled="!prev" @click="prev && emit('go', prev)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <p class="min-w-[150px] text-center font-medium tabular-nums">{{ month ? `${fmtMonth(month)} count` : '…' }}</p>
    <button class="btn btn-quiet btn-sm" aria-label="Next count" :disabled="!next" @click="next && emit('go', next)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
  </div>
</template>
