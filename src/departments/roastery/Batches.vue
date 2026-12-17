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
const dayKey = ref(0); // remounts the day view after machines change
function openDay(d: string) {
  day.value = d;
  view.value = 'day';
}

// ---------- machines ----------
interface MachineForm { id: number; name: string; batch_capacity_kg: string; batches_per_hour: string; note: string; active: boolean }
const machines = ref<MachineForm[] | null>(null);
const original = ref('');
const machineError = ref<string | null>(null);
const busy = ref(false);
const s = (v: number | null) => (v == null ? '' : String(v));
const n = (v: string) => (v === '' ? null : Number(v));
async function openMachines() {
  machineError.value = null;
  const { machines: list } = await api<{ machines: RoastMachine[] }>(`/roastery/batches?from=${day.value}&to=${day.value}`);
  machines.value = list.map((m) => ({ id: m.id, name: m.name, batch_capacity_kg: s(m.batch_capacity_kg), batches_per_hour: s(m.batches_per_hour), note: m.note, active: !!m.active }));
  original.value = JSON.stringify(machines.value);
}
async function saveMachines() {
  busy.value = true;
  machineError.value = null;
  try {
    const before = new Map((JSON.parse(original.value) as MachineForm[]).map((m) => [m.id, JSON.stringify(m)]));
    for (const m of machines.value!) {
      if (before.get(m.id) === JSON.stringify(m)) continue;
      if (!m.id && !m.name.trim()) continue;
      const body = { name: m.name, batch_capacity_kg: n(m.batch_capacity_kg), batches_per_hour: n(m.batches_per_hour), note: m.note, active: m.active };
      if (m.id) await api(`/roastery/machines/${m.id}`, { method: 'PATCH', body });
      else m.id = (await api<{ machine: { id: number } }>('/roastery/machines', { body })).machine.id;
    }
    machines.value = null;
    dayKey.value++;
  } catch (e) {
    machineError.value = (e as Error).message;
  } finally {
    busy.value = false;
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

  <BatchDay v-if="view === 'day'" :key="dayKey" v-model:date="day" />
  <BatchSummary v-else :key="dayKey" @open-day="openDay" />

  <Modal v-if="machines" title="Machines" wide @close="machines = null">
    <form @submit.prevent="saveMachines">
      <ErrorBox :error="machineError" />
      <p class="mb-4 text-[13px] text-ink-2">Batch capacity and rated batches an hour drive the capacity KPIs. Leave them empty until known.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[640px] text-[13px]">
          <thead><tr><th>Name</th><th class="w-28 num">Batch kg</th><th class="w-28 num">Batches an hour</th><th>Note</th><th class="w-16">In use</th></tr></thead>
          <tbody>
            <tr v-for="(m, i) in machines" :key="m.id || `new${i}`">
              <td><input v-model="m.name" class="input h-8" maxlength="80" :required="!!m.id" aria-label="Name" /></td>
              <td><input v-model="m.batch_capacity_kg" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" aria-label="Batch capacity in kg" /></td>
              <td><input v-model="m.batches_per_hour" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" aria-label="Rated batches an hour" /></td>
              <td><input v-model="m.note" class="input h-8" maxlength="300" aria-label="Note" /></td>
              <td><input v-model="m.active" type="checkbox" class="h-4 w-4 accent-ink" aria-label="In use" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-quiet btn-sm mt-3" @click="machines.push({ id: 0, name: '', batch_capacity_kg: '', batches_per_hour: '', note: '', active: true })"><Plus :size="16" :stroke-width="1.5" />Add machine</button>
      <div class="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="machines = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save machines' }}</button>
      </div>
    </form>
  </Modal>
</template>
