<script setup lang="ts">
// One meeting: the supplier, the date and what was discussed. The editor loads only here.
import { defineAsyncComponent, useId } from 'vue';
import { todayLocal } from '@/format';
import { MAX_SUPPLIER, type MeetingInput } from '../../../worker/meetings';

const NotesEditor = defineAsyncComponent(() => import('./NotesEditor.vue'));
defineProps<{ suppliers: string[] }>();
const m = defineModel<MeetingInput>({ required: true });
const id = useId();
</script>

<template>
  <div class="grid gap-x-3 sm:grid-cols-[1fr_auto]">
    <div class="field">
      <label class="label" :for="`${id}s`">Supplier</label>
      <input :id="`${id}s`" v-model="m.supplier" class="input" required :maxlength="MAX_SUPPLIER" :list="`${id}l`" autocomplete="off" placeholder="Name of the supplier" />
      <datalist :id="`${id}l`"><option v-for="s in suppliers" :key="s" :value="s" /></datalist>
    </div>
    <div class="field">
      <label class="label" :for="`${id}d`">Meeting date</label>
      <input :id="`${id}d`" v-model="m.date" type="date" class="input sm:w-44" required :max="todayLocal()" />
    </div>
  </div>
  <div class="flex flex-col gap-1.5">
    <p class="label">What did you discuss?</p>
    <NotesEditor v-model="m.notes" label="What did you discuss?" />
  </div>
</template>
