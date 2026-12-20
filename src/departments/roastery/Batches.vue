<script setup lang="ts">
// Roasting batches: enter a day machine by machine, or read the KPIs for a period.
import { ref } from 'vue';
import { Plus, Settings2 } from 'lucide-vue-next';
import { api } from '@/api';
import { todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import BatchDay from './BatchDay.vue';
import BatchSummary from './BatchSummary.vue';
import type { RoastMachine } from './types';

const view = ref<'day' | 'summary'>('day');
const day = ref(todayLocal());
const summaryKey = ref(0); // the KPI view reloads after machines change
const dayView = ref<InstanceType<typeof BatchDay> | null>(null);
const pageError = ref<string | null>(null);
function openDay(d: string) {
  // Through the day view's own guard: asks before dropping unsaved entries, and waits out a save.
  dayView.value?.go(d);
  view.value = 'day';
}

// ---------- machines ----------
interface MachineForm { id: number; name: string; batch_capacity_kg: string | number; minutes_per_batch: string | number; staff: string | number; note: string; active: boolean }
const machines = ref<MachineForm[] | null>(null);
// What each machine looked like when loaded or last saved, so Save sends only rows that changed since.
let saved = new Map<number, string>();
const machineError = ref<string | null>(null);
const busy = ref(false);
const s = (v: number | null) => (v == null ? '' : String(v));
const n = (v: string | number) => (v === '' || v == null ? null : Number(v));
// Number boxes hand back numbers once typed in; compare 8 and "8" as the same.
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));
async function openMachines() {
  machineError.value = null;
  pageError.value = null;
  let list: RoastMachine[];
  try {
    list = (await api<{ machines: RoastMachine[] }>(`/roastery/batches?from=${day.value}&to=${day.value}`)).machines;
  } catch (e) {
    pageError.value = (e as Error).message;
    return;
  }
  machines.value = list.map((m) => ({ id: m.id, name: m.name, batch_capacity_kg: s(m.batch_capacity_kg), minutes_per_batch: s(m.minutes_per_batch), staff: s(m.staff), note: m.note, active: !!m.active }));
  saved = new Map(machines.value.map((m) => [m.id, norm(m)]));
}
async function saveMachines() {
  busy.value = true;
  machineError.value = null;
  let wrote = false;
  try {
    for (const m of machines.value!) {
      if (m.id ? saved.get(m.id) === norm(m) : !m.name.trim()) continue;
      const body = { name: m.name, batch_capacity_kg: n(m.batch_capacity_kg), minutes_per_batch: n(m.minutes_per_batch), staff: n(m.staff), note: m.note, active: m.active };
      if (m.id) await api(`/roastery/machines/${m.id}`, { method: 'PATCH', body });
      else m.id = (await api<{ machine: { id: number } }>('/roastery/machines', { body })).machine.id;
      wrote = true;
      saved.set(m.id, norm(m)); // only this row: a later failure leaves the rest to be sent again
    }
    machines.value = null;
  } catch (e) {
    machineError.value = (e as Error).message;
  } finally {
    busy.value = false;
    // Even after a partial failure, the screens pick up what was saved; the day keeps what the user typed.
    if (wrote) {
      summaryKey.value++;
      dayView.value?.refresh();
    }
  }
}
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="View">
      <button class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="view === 'day' ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="view = 'day'">Enter a day</button>
      <button class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="view === 'summary' ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="view = 'summary'">KPIs</button>
    </div>
    <button class="btn btn-quiet btn-sm" @click="openMachines"><Settings2 :size="16" :stroke-width="1.5" />Machines</button>
  </div>

  <ErrorBox :error="pageError" />
  <!-- The day view stays mounted while the KPIs show, so unsaved entries are kept -->
  <div v-show="view === 'day'"><BatchDay ref="dayView" v-model:date="day" /></div>
  <BatchSummary v-if="view === 'summary'" :key="summaryKey" @open-day="openDay" />

  <Modal v-if="machines" title="Machines" wide @close="machines = null">
    <form @submit.prevent="saveMachines">
      <ErrorBox :error="machineError" />
      <p class="mb-4 text-[13px] text-ink-2">Minutes a batch and staff are the usual for each machine. New batches take them, for kg per machine hour and kg per labour hour; a batch can have its own minutes. Batches already saved keep what they were saved with.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[720px] text-[13px]">
          <thead><tr><th>Name</th><th class="w-24 num">Batch kg</th><th class="w-28 num">Minutes a batch</th><th class="w-20 num">Staff</th><th>Note</th><th class="w-16">In use</th></tr></thead>
          <tbody>
            <tr v-for="(m, i) in machines" :key="m.id || `new${i}`">
              <td><input v-model="m.name" class="input h-8" maxlength="80" :required="!!m.id" aria-label="Name" /></td>
              <td><input v-model="m.batch_capacity_kg" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" aria-label="Batch capacity in kg" /></td>
              <td><input v-model="m.minutes_per_batch" class="input h-8 text-right tabular-nums" type="number" min="0" max="600" step="any" inputmode="decimal" aria-label="Minutes a batch" /></td>
              <td><input v-model="m.staff" class="input h-8 text-right tabular-nums" type="number" min="0" max="100" step="1" inputmode="numeric" aria-label="Staff on this machine" /></td>
              <td><input v-model="m.note" class="input h-8" maxlength="300" aria-label="Note" /></td>
              <td><input v-model="m.active" type="checkbox" class="h-4 w-4 accent-ink" aria-label="In use" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-quiet btn-sm mt-3" @click="machines.push({ id: 0, name: '', batch_capacity_kg: '', minutes_per_batch: '', staff: '', note: '', active: true })"><Plus :size="16" :stroke-width="1.5" />Add machine</button>
      <div class="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="machines = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save machines' }}</button>
      </div>
    </form>
  </Modal>
</template>
