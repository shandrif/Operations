<script setup lang="ts">
// Packaging: enter what was packed each day, or read totals for a period. Material stock has its own tab.
import { ref } from 'vue';
import { todayLocal } from '@/format';
import PackDay from './PackDay.vue';
import PackSummary from './PackSummary.vue';

const view = ref<'day' | 'summary'>('day');
const day = ref(todayLocal());
const dayView = ref<InstanceType<typeof PackDay> | null>(null);
function openDay(d: string) {
  dayView.value?.go(d);
  view.value = 'day';
}
const tabs = [
  { key: 'day', label: 'Enter a day' },
  { key: 'summary', label: 'Summary' },
] as const;
</script>

<template>
  <div class="mb-4 flex rounded-[10px] border border-line-strong bg-card p-0.5 w-fit" role="group" aria-label="View">
    <button v-for="t in tabs" :key="t.key" class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="view === t.key ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="view = t.key">{{ t.label }}</button>
  </div>
  <!-- The day view stays mounted while the others show, so unsaved entries are kept -->
  <div v-show="view === 'day'"><PackDay ref="dayView" v-model:date="day" /></div>
  <PackSummary v-if="view === 'summary'" @open-day="openDay" />
</template>
