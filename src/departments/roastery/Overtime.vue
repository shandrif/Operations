<script setup lang="ts">
// Overtime: each employee's extra hours on a day, and why. One month at a time.
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, fmtMonth, saudiNow, shiftMonth } from '@/format';
import { overtimeByEmployee } from '../../../worker/overtime';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import type { OvertimeData, OvertimeLine } from './types';

const thisMonth = saudiNow().slice(0, 7);
const month = ref(thisMonth);
const load = useLoad(() => api<OvertimeData>(`/roastery/overtime?month=${month.value}`), [month]);
const { error, reload } = load;
const data = computed(() => (load.data.value?.month === month.value ? load.data.value : null));
const lines = computed(() => data.value?.lines ?? []);
const total = computed(() => lines.value.reduce((s, l) => s + l.hours, 0));
const people = computed(() => overtimeByEmployee(lines.value));
const most = computed(() => people.value[0]?.hours ?? 0);
const h = (n: number) => fmt(n, places(n)).replace(/(\.\d)0$/, '$1');
// Hours are in quarter steps: 0, 1 or 2 decimals, so the cards match the table
const places = (n: number) => (Number.isInteger(n) ? 0 : Number.isInteger(Math.round(n * 1000) / 100) ? 1 : 2);

// ---------- form ----------
interface Form { id: number; name: string; employee_id: string; date: string; hours: string | number; reason: string; max: string }
const form = ref<Form | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);
let autoId = ''; // the ID last filled in from a name, so a typed ID is never replaced
function open(l?: OvertimeLine) {
  formError.value = null;
  autoId = '';
  const max = saudiNow().slice(0, 10);
  const date = month.value === max.slice(0, 7) ? max : `${month.value}-01`;
  form.value = l ? { id: l.id, name: l.name, employee_id: l.employee_id, date: l.date, hours: l.hours, reason: l.reason, max } : { id: 0, name: '', employee_id: '', date, hours: '', reason: '', max };
}
// Picking a name used before fills in that person's employee ID, if the box is empty or was filled from an earlier name.
function nameChanged() {
  const f = form.value!;
  const p = data.value?.people.find((x) => x.name.toLowerCase() === f.name.trim().toLowerCase());
  if (p && (!f.employee_id || f.employee_id === autoId)) f.employee_id = autoId = p.employee_id;
}
async function run(fn: () => Promise<unknown>) {
  busy.value = true;
  formError.value = null;
  try {
    await fn();
    form.value = null;
    await reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function save() {
  const f = form.value!;
  const body = { name: f.name, employee_id: f.employee_id, date: f.date, hours: f.hours === '' ? null : Number(f.hours), reason: f.reason };
  return run(async () => {
    if (f.id) await api(`/roastery/overtime/${f.id}`, { method: 'PATCH', body });
    else await api('/roastery/overtime', { body });
    month.value = f.date.slice(0, 7); // show the month the line was saved in
  });
}
function remove() {
  const f = form.value!;
  if (confirm(`Delete ${f.name}'s overtime on ${fmtDate(f.date)}?`)) run(() => api(`/roastery/overtime/${f.id}`, { method: 'DELETE' }));
}
</script>

<template>
  <ErrorBox :error="error" />

  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-icon" aria-label="Previous month" @click="month = shiftMonth(month, -1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="w-40 text-center text-[17px] font-semibold">{{ fmtMonth(month) }}</h2>
      <button class="btn btn-quiet btn-icon" aria-label="Next month" :disabled="month >= thisMonth" @click="month = shiftMonth(month, 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <button class="btn" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add overtime</button>
  </div>

  <template v-if="data">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
      <StatCard label="Overtime hours" :value="total" :decimals="places(total)" unit="h" :detail="`${fmt(lines.length)} ${lines.length === 1 ? 'entry' : 'entries'} in ${fmtMonth(month)}`" />
      <StatCard label="Employees" :value="people.length" detail="With overtime this month" />
      <StatCard label="Most hours" :value="most" :decimals="places(most)" unit="h" :detail="people[0] ? people[0].name : 'No overtime yet'" />
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section class="card relative overflow-x-auto">
        <table class="table min-w-[680px] text-[13px]">
          <thead>
            <tr><th>Name</th><th>Employee ID</th><th>Date</th><th class="num">Hours</th><th>Reason</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
          </thead>
          <tbody>
            <tr v-for="l in lines" :key="l.id">
              <td class="whitespace-nowrap text-sm">{{ l.name }}</td>
              <td class="code whitespace-nowrap">{{ l.employee_id }}</td>
              <td class="whitespace-nowrap text-ink-2">{{ fmtDate(l.date) }}</td>
              <td class="num text-sm font-medium">{{ h(l.hours) }}</td>
              <td class="whitespace-normal">{{ l.reason }}</td>
              <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit ${l.name} on ${fmtDate(l.date)}`" @click="open(l)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
            </tr>
            <tr v-if="!lines.length">
              <td colspan="6" class="text-ink-3">No overtime in {{ fmtMonth(month) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section v-if="people.length" class="card card-pad self-start">
        <h3 class="mb-3 text-[15px] font-medium">By employee</h3>
        <ul class="space-y-3">
          <li v-for="p in people" :key="p.employee_id">
            <div class="flex items-baseline justify-between gap-3 text-[13px]">
              <span class="truncate">{{ p.name }} <span class="text-ink-3">· {{ p.days }} {{ p.days === 1 ? 'day' : 'days' }}</span></span>
              <span class="font-medium tabular-nums">{{ h(p.hours) }} h</span>
            </div>
            <div class="mt-1 h-1.5 rounded-full bg-raised"><div class="h-1.5 rounded-full bg-good" :style="{ width: `${(p.hours / most) * 100}%` }" /></div>
          </li>
        </ul>
      </section>
    </div>
  </template>

  <datalist id="ot-people"><option v-for="p in data?.people ?? []" :key="p.employee_id" :value="p.name">{{ p.employee_id }}</option></datalist>

  <Modal v-if="form" :title="form.id ? 'Edit overtime' : 'Add overtime'" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-x-3">
        <div class="field"><label class="label" for="on">Name</label><input id="on" v-model="form.name" class="input" list="ot-people" required maxlength="80" @change="nameChanged" /></div>
        <div class="field"><label class="label" for="oi">Employee ID</label><input id="oi" v-model="form.employee_id" class="input font-mono" required maxlength="40" /></div>
        <div class="field"><label class="label" for="od">Date</label><input id="od" v-model="form.date" class="input" type="date" required :max="form.max" /></div>
        <div class="field"><label class="label" for="oh">Hours</label><input id="oh" v-model="form.hours" class="input tabular-nums" type="number" required min="0.25" max="24" step="0.25" inputmode="decimal" placeholder="2.5" /></div>
      </div>
      <div class="field"><label class="label" for="or">Reason</label><input id="or" v-model="form.reason" class="input" required maxlength="300" placeholder="For example Extra roasting for a B2B order" /></div>
      <div class="flex items-center justify-between gap-2">
        <button v-if="form.id" type="button" class="btn btn-quiet text-bad" :disabled="busy" @click="remove">Delete</button>
        <span v-else />
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
          <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
    </form>
  </Modal>
</template>
