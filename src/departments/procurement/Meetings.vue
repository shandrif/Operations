<script setup lang="ts">
// Supplier meetings: every meeting, newest first. Most come in with the weekly upload; they can also be added here.
import { computed, ref } from 'vue';
import { Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { fmt, fmtDate } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import type { MeetingInput } from '../../../worker/meetings';
import MeetingFields from './MeetingFields.vue';
import NotesView from './NotesView';
import { useLeaveGuard } from './useLeaveGuard';
import { blankMeeting, type Meeting, type ProcurementData } from './types';

const props = defineProps<{ data: ProcurementData }>();
const emit = defineEmits<{ changed: [] }>();

const search = ref('');
const shown = computed(() => {
  const q = search.value.trim().toLowerCase();
  return props.data.meetings.filter((m) => !q || `${m.supplier} ${m.notes_text}`.toLowerCase().includes(q));
});

const editing = ref<{ id: number; form: MeetingInput; was: string } | null>(null);
const removing = ref<Meeting | null>(null);
const busy = ref(false);
const formError = ref<string | null>(null);
function open(m?: Meeting) {
  formError.value = null;
  const form = m ? { supplier: m.supplier, date: m.date, notes: m.notes } : blankMeeting();
  editing.value = { id: m?.id ?? 0, form, was: JSON.stringify(form) };
}
const dirty = () => !!editing.value && JSON.stringify(editing.value.form) !== editing.value.was;
const leave = useLeaveGuard(dirty);
const close = () => leave() && (editing.value = null);

async function run(fn: () => Promise<unknown>) {
  busy.value = true;
  formError.value = null;
  try {
    await fn();
    editing.value = null;
    removing.value = null;
    emit('changed');
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const save = () => run(() => api(`/procurement/meetings${editing.value!.id ? `/${editing.value!.id}` : ''}`, { method: editing.value!.id ? 'PUT' : 'POST', body: editing.value!.form }));
const remove = () => run(() => api(`/procurement/meetings/${removing.value!.id}`, { method: 'DELETE' }));
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <input v-model="search" type="search" class="input w-full sm:w-72" placeholder="Supplier or notes" aria-label="Search meetings" />
    <p class="text-[13px] text-ink-3 tabular-nums">{{ fmt(shown.length) }} {{ shown.length === 1 ? 'meeting' : 'meetings' }}</p>
    <button class="btn sm:ml-auto" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add meeting</button>
  </div>

  <p v-if="!shown.length" class="card px-6 py-12 text-center text-ink-2">{{ data.meetings.length ? 'No meetings match' : 'No supplier meetings yet. They are asked for with each weekly upload.' }}</p>
  <div v-else class="card divide-y divide-line">
    <article v-for="m in shown" :key="m.id" class="grid gap-x-6 gap-y-2 px-5 py-5 md:grid-cols-[220px_minmax(0,1fr)_auto]">
      <div>
        <h2 class="font-medium">{{ m.supplier }}</h2>
        <p class="text-[13px] text-ink-2">{{ fmtDate(m.date) }}</p>
        <p v-if="m.created_by_name" class="text-[13px] text-ink-3">Added by {{ m.created_by_name }}</p>
      </div>
      <NotesView :notes="m.notes" class="max-w-[72ch] min-w-0 break-words" />
      <div class="flex gap-2">
        <button class="btn btn-quiet btn-icon btn-sm" :aria-label="`Edit the meeting with ${m.supplier}`" title="Edit" @click="open(m)"><Pencil :size="16" :stroke-width="1.5" /></button>
        <button class="btn btn-quiet btn-icon btn-sm" :aria-label="`Remove the meeting with ${m.supplier}`" title="Remove" @click="((removing = m), (formError = null))"><Trash2 :size="16" :stroke-width="1.5" /></button>
      </div>
    </article>
  </div>

  <Modal v-if="editing" :title="editing.id ? 'Edit meeting' : 'Add meeting'" wide @close="close">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <MeetingFields v-model="editing.form" :suppliers="data.suppliers" />
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="close">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
  <Modal v-if="removing" title="Remove meeting" @close="removing = null">
    <ErrorBox :error="formError" />
    <p class="mb-5">Remove the meeting with {{ removing.supplier }} on {{ fmtDate(removing.date) }} and its notes?</p>
    <div class="flex justify-end gap-2">
      <button class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="remove">Remove</button>
    </div>
  </Modal>
</template>
