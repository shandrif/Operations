<script setup lang="ts">
import { computed } from 'vue';
import { useEngine } from './engine';
import { STATUS_TONE, en, toneClass } from './engine/labels';

// The artifact's status tags for an item (stTag): status, redistribute, new, manual consumption, check data.
const props = defineProps<{ item: any }>();
const { engine, version } = useEngine();
const tags = computed(() => {
  version.value;
  const E = engine.value;
  const a = props.item;
  if (!E || !a) return [];
  const s = E.stOf(a);
  const t: { label: string; cls: string; title?: string }[] = [{ label: en(E.ST[s]), cls: toneClass(STATUS_TONE[s]) }];
  if (E.RI[a.i]) t.push({ label: 'Redistribute', cls: 'badge-tan' });
  if (a.isNew) t.push({ label: 'New', cls: '' });
  if (a.ovr) t.push({ label: 'Manual consumption', cls: '', title: `${a.ovr.why || ''} — ${a.ovr.by || ''}` });
  if (a.dq) t.push({ label: 'Check data', cls: 'badge-bad', title: a.dq.join(', ') });
  return t;
});
</script>

<template>
  <span class="inline-flex flex-wrap gap-1">
    <span v-for="t in tags" :key="t.label" class="badge" :class="t.cls" :title="t.title">{{ t.label }}</span>
  </span>
</template>
