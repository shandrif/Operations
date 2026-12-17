<script setup lang="ts">
import { ref } from 'vue';
import { fmt } from '@/format';

// A number field inside a table: shows the formatted figure, the plain number while editing, saves on change.
const props = defineProps<{ value: number | null; label: string; decimals?: number; integer?: boolean }>();
const emit = defineEmits<{ save: [value: number | null] }>();

const editing = ref(false);
const draft = ref('');
const bad = ref(false);

function focus() {
  editing.value = true;
  bad.value = false;
  draft.value = props.value == null ? '' : String(props.value);
}
function commit() {
  const s = draft.value.replace(/,/g, '').trim();
  const n = s === '' ? null : Number(s);
  if (n != null && (!Number.isFinite(n) || n < 0 || (props.integer && !Number.isInteger(n)))) {
    bad.value = true; // keep what was typed on screen so it can be corrected
    return;
  }
  editing.value = false;
  bad.value = false;
  if (n !== props.value) emit('save', n);
}
</script>

<template>
  <input
    :value="editing ? draft : value == null ? '' : fmt(value, decimals ?? 0)"
    inputmode="decimal"
    class="input h-8 w-full min-w-[92px] px-2 text-right text-sm tabular-nums"
    :class="bad ? 'border-bad outline-bad' : ''"
    :aria-label="label"
    :aria-invalid="bad || undefined"
    :title="bad ? 'Enter a number of 0 or more' : undefined"
    placeholder="–"
    @focus="focus"
    @input="draft = ($event.target as HTMLInputElement).value"
    @change="commit"
    @blur="editing && !bad && commit()"
    @keydown.enter="($event.target as HTMLInputElement).blur()"
  />
</template>
