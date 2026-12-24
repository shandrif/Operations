<script setup lang="ts">
// The machines listed under Machines, or any other name typed in.
import { nextTick, ref } from 'vue';

const props = defineProps<{ id: string; machines: string[] }>();
const model = defineModel<string>({ required: true });

const OTHER = '+other';
const typing = ref(!!model.value && !props.machines.includes(model.value));
const input = ref<HTMLInputElement | null>(null);
function pick(v: string) {
  typing.value = v === OTHER;
  model.value = typing.value ? '' : v;
  if (typing.value) nextTick(() => input.value?.focus());
}
</script>

<template>
  <div class="field">
    <label class="label" :for="id">Machine</label>
    <select :id="id" class="input" required :value="typing ? OTHER : model" @change="pick(($event.target as HTMLSelectElement).value)">
      <option value="" disabled>Choose a machine</option>
      <option v-for="m in machines" :key="m" :value="m">{{ m }}</option>
      <option :value="OTHER">Other, type a name</option>
    </select>
    <input v-if="typing" ref="input" v-model.trim="model" class="input mt-2" required maxlength="80" aria-label="Machine name" placeholder="For example Conveyor belt" />
  </div>
</template>
