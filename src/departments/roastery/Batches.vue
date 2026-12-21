<script setup lang="ts">
// Roasting batches, filled in like the PRODUCTION UPDATES workbook: each month keeps its sheet's own formulas, so every
// figure is what Excel would show. Enter a day's batches, or read the month with its totals.
import { computed, onMounted, ref } from 'vue';
import { ChevronLeft, ChevronRight, Plus, Scale, Settings2 } from 'lucide-vue-next';
import { api } from '@/api';
import { fmtMonth, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { evaluate, type SheetData } from '../../../worker/sheet';
import { batchSizeChanges, batchSizes, readLayout, type BatchSize } from '../../../worker/roast-sheet';
import RoastDayForm from './RoastDayForm.vue';
import RoastMonthView from './RoastMonthView.vue';
import type { RoastMachine, RoastSheet, RoastSheetTab } from './types';

// ---------- months ----------
const tabs = ref<RoastSheetTab[]>([]);
const canStart = ref<string | null>(null);
const month = ref<string | null>(null);
const data = ref<SheetData | null>(null);
const loadedFor = ref<string | null>(null);
const pageError = ref<string | null>(null);
const view = ref<'day' | 'month'>('day');
const date = ref(todayLocal());
const dayForm = ref<InstanceType<typeof RoastDayForm> | null>(null);

const layout = computed(() => (data.value ? readLayout(data.value) : null));
const values = computed(() => (data.value ? evaluate(data.value.cells) : new Map()));
const index = computed(() => tabs.value.findIndex((t) => t.month === month.value));

async function loadTabs() {
  const r = await api<{ sheets: RoastSheetTab[]; can_start: string | null }>('/roastery/roast-sheets');
  tabs.value = r.sheets;
  canStart.value = r.can_start;
}
async function loadSheet() {
  const m = month.value!;
  try {
    const r = await api<RoastSheet>(`/roastery/roast-sheets/${m}`);
    if (month.value !== m) return;
    data.value = r.data;
    loadedFor.value = m;
  } catch (e) {
    pageError.value = (e as Error).message;
  }
}
const leaveOk = () => !dayForm.value?.dirty || confirm('Discard the changes to this day?');
async function openMonth(m: string) {
  if (m === month.value || !leaveOk()) return;
  pageError.value = null;
  month.value = m;
  data.value = null;
  await loadSheet();
  // Keep the same day of the month where it exists, else the first day.
  const days = layout.value?.days ?? [];
  const same = days.find((d) => d.date.slice(8) === date.value.slice(8));
  date.value = (days.find((d) => d.date === todayLocal()) ?? same ?? days[0])?.date ?? date.value;
}
async function startMonth() {
  if (!canStart.value || !leaveOk()) return;
  pageError.value = null;
  try {
    const r = await api<{ month: string }>('/roastery/roast-sheets', { body: { month: canStart.value } });
    await loadTabs();
    await openMonth(r.month);
  } catch (e) {
    pageError.value = (e as Error).message;
  }
}
function openDay(d: string) {
  date.value = d;
  view.value = 'day';
}
function setView(v: 'day' | 'month') {
  if (v !== view.value && (v === 'day' || leaveOk())) view.value = v;
}
onMounted(async () => {
  try {
    await loadTabs();
    const today = todayLocal().slice(0, 7);
    const m = tabs.value.find((t) => t.month === today) ?? tabs.value.at(-1);
    if (m) await openMonth(m.month);
  } catch (e) {
    pageError.value = (e as Error).message;
  }
});

// ---------- batch sizes: the kg each batch of a blend counts as ----------
interface SizeForm { letter: string; label: string; green: string | number; roasted: string | number }
const sizes = ref<SizeForm[] | null>(null);
const sizeError = ref<string | null>(null);
const sizeBusy = ref(false);
function openSizes() {
  if (!data.value || !layout.value || !leaveOk()) return;
  sizeError.value = null;
  sizes.value = batchSizes(data.value, layout.value).map((b: BatchSize) => ({ ...b, green: s(b.green), roasted: s(b.roasted) }));
}
const loss = (z: SizeForm) => (Number(z.green) > 0 && z.roasted !== '' ? `${Math.round((1 - Number(z.roasted) / Number(z.green)) * 1000) / 10}%` : '');
async function saveSizes() {
  sizeBusy.value = true;
  sizeError.value = null;
  try {
    const list = sizes.value!.map((z) => ({ letter: z.letter, green: Number(z.green), roasted: Number(z.roasted) }));
    const changes = batchSizeChanges(data.value!, layout.value!, list);
    if (changes.length) await api(`/roastery/roast-sheets/${month.value}`, { method: 'PATCH', body: { changes } });
    sizes.value = null;
    await loadSheet();
  } catch (e) {
    sizeError.value = (e as Error).message;
    if ((e as Error).message.includes('reloaded')) await loadSheet();
  } finally {
    sizeBusy.value = false;
  }
}

// ---------- machines (the Maintenance tab's list) ----------
interface MachineForm { id: number; name: string; batch_capacity_kg: string | number; note: string; active: boolean }
const machines = ref<MachineForm[] | null>(null);
// What each machine looked like when loaded or last saved, so Save sends only rows that changed since.
let saved = new Map<number, string>();
const machineError = ref<string | null>(null);
const busy = ref(false);
const s = (v: number | null) => (v == null ? '' : String(v));
const n = (v: string | number) => (v === '' || v == null ? null : Number(v));
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));
async function openMachines() {
  machineError.value = null;
  pageError.value = null;
  try {
    const list = (await api<{ machines: RoastMachine[] }>('/roastery/machines')).machines;
    machines.value = list.map((m) => ({ id: m.id, name: m.name, batch_capacity_kg: s(m.batch_capacity_kg), note: m.note, active: !!m.active }));
    saved = new Map(machines.value.map((m) => [m.id, norm(m)]));
  } catch (e) {
    pageError.value = (e as Error).message;
  }
}
async function saveMachines() {
  busy.value = true;
  machineError.value = null;
  try {
    for (const m of machines.value!) {
      if (m.id ? saved.get(m.id) === norm(m) : !m.name.trim()) continue;
      const body = { name: m.name, batch_capacity_kg: n(m.batch_capacity_kg), note: m.note, active: m.active };
      if (m.id) await api(`/roastery/machines/${m.id}`, { method: 'PATCH', body });
      else m.id = (await api<{ machine: { id: number } }>('/roastery/machines', { body })).machine.id;
      saved.set(m.id, norm(m)); // only this row: a later failure leaves the rest to be sent again
    }
    machines.value = null;
  } catch (e) {
    machineError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <button class="btn btn-quiet btn-icon btn-sm" :disabled="index <= 0" aria-label="Month before" @click="openMonth(tabs[index - 1].month)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <select class="input h-8 w-auto text-[13px]" :value="month ?? ''" aria-label="Month" @change="openMonth(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = month ?? ''">
        <option v-for="t in [...tabs].reverse()" :key="t.month" :value="t.month">{{ fmtMonth(t.month) }}</option>
      </select>
      <button class="btn btn-quiet btn-icon btn-sm" :disabled="index < 0 || index >= tabs.length - 1" aria-label="Month after" @click="openMonth(tabs[index + 1].month)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
      <button v-if="canStart" class="btn btn-quiet btn-sm" @click="startMonth"><Plus :size="16" :stroke-width="1.5" />Start {{ fmtMonth(canStart) }}</button>
    </div>
    <div class="flex items-center gap-2">
      <div class="flex rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="View">
        <button class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="view === 'day' ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="setView('day')">Enter a day</button>
        <button class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="view === 'month' ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="setView('month')">Month</button>
      </div>
      <button class="btn btn-quiet btn-sm" :disabled="!layout" @click="openSizes"><Scale :size="16" :stroke-width="1.5" />Batch sizes</button>
      <button class="btn btn-quiet btn-sm" @click="openMachines"><Settings2 :size="16" :stroke-width="1.5" />Machines</button>
    </div>
  </div>

  <ErrorBox :error="pageError" />
  <p v-if="!data && !pageError" class="text-ink-3">Loading…</p>
  <p v-else-if="data && !layout" class="card card-pad text-ink-3">This month's sheet has no dates.</p>
  <template v-else-if="data && layout && loadedFor === month">
    <RoastDayForm v-if="view === 'day'" ref="dayForm" v-model:date="date" :month="month!" :data="data" :layout="layout" @saved="loadSheet" />
    <RoastMonthView v-else :data="data" :layout="layout" :values="values" @open-day="openDay" />
  </template>

  <Modal v-if="sizes" :title="`Batch sizes, ${fmtMonth(month!)}`" wide @close="sizes = null">
    <form @submit.prevent="saveSizes">
      <ErrorBox :error="sizeError" />
      <p class="mb-4 text-[13px] text-ink-2">How many kg one batch of each blend counts as: green coffee going in and roasted coffee coming out. Used for every day and total of {{ fmtMonth(month!) }}, and copied into each new month.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[520px] text-[13px]">
          <thead><tr><th>Blend</th><th class="w-32 num">Green kg</th><th class="w-32 num">Roasted kg</th><th class="w-20 num">Loss</th></tr></thead>
          <tbody>
            <tr v-for="z in sizes" :key="z.letter">
              <td>{{ z.label }}</td>
              <td class="py-1.5"><input v-model="z.green" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" required :aria-label="`Green kg per batch of ${z.label}`" /></td>
              <td class="py-1.5"><input v-model="z.roasted" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" required :aria-label="`Roasted kg per batch of ${z.label}`" /></td>
              <td class="num text-ink-3 tabular-nums">{{ loss(z) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="sizes = null">Cancel</button>
        <button class="btn" :disabled="sizeBusy">{{ sizeBusy ? 'Saving…' : 'Save batch sizes' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="machines" title="Machines" wide @close="machines = null">
    <form @submit.prevent="saveMachines">
      <ErrorBox :error="machineError" />
      <p class="mb-4 text-[13px] text-ink-2">The machines the Maintenance tab offers.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[560px] text-[13px]">
          <thead><tr><th>Name</th><th class="w-24 num">Batch kg</th><th>Note</th><th class="w-16">In use</th></tr></thead>
          <tbody>
            <tr v-for="(m, i) in machines" :key="m.id || `new${i}`">
              <td><input v-model="m.name" class="input h-8" maxlength="80" :required="!!m.id" aria-label="Name" /></td>
              <td><input v-model="m.batch_capacity_kg" class="input h-8 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" aria-label="Batch capacity in kg" /></td>
              <td><input v-model="m.note" class="input h-8" maxlength="300" aria-label="Note" /></td>
              <td><input v-model="m.active" type="checkbox" class="h-4 w-4 accent-ink" aria-label="In use" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-quiet btn-sm mt-3" @click="machines.push({ id: 0, name: '', batch_capacity_kg: '', note: '', active: true })"><Plus :size="16" :stroke-width="1.5" />Add machine</button>
      <div class="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="machines = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save machines' }}</button>
      </div>
    </form>
  </Modal>
</template>
