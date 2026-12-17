<script setup lang="ts">
// Gas availability: each reading of how much gas the roastery has left, and the change since the one before.
import { computed, ref } from 'vue';
import { Pencil, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmtDate, saudiNow } from '@/format';
import { GAS_UNITS, gasHistory } from '../../../worker/gas';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import type { GasReadingRow } from './types';

const { data, error, reload } = useLoad(() => api<{ readings: GasReadingRow[] }>('/roastery/gas'));
const readings = computed(() => gasHistory(data.value?.readings ?? []));
const latest = computed(() => readings.value[0]);
// Up to 3 decimals, as typed, without trailing zeros
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
const amount = (n: number, unit: string) => `${nf.format(n)}${unit === '%' ? '%' : ` ${unit}`}`;
const signed = (n: number, unit: string) => (n > 0 ? `+${amount(n, unit)}` : amount(n, unit));
const daysAgo = computed(() => {
  if (!latest.value) return null;
  return Math.round((Date.parse(`${saudiNow().slice(0, 10)}T00:00:00Z`) - Date.parse(`${latest.value.date}T00:00:00Z`)) / 86_400_000);
});

// ---------- form ----------
interface Form { id: number; date: string; amount: string | number; unit: string; note: string; max: string }
const form = ref<Form | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);
function open(r?: GasReadingRow) {
  formError.value = null;
  const max = saudiNow().slice(0, 10);
  form.value = r
    ? { id: r.id, date: r.date, amount: r.amount, unit: r.unit, note: r.note, max }
    : { id: 0, date: max, amount: '', unit: latest.value?.unit ?? 'kg', note: '', max };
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
  const body = { date: f.date, amount: f.amount === '' ? null : Number(f.amount), unit: f.unit, note: f.note };
  return run(() => (f.id ? api(`/roastery/gas/${f.id}`, { method: 'PATCH', body }) : api('/roastery/gas', { body })));
}
function remove() {
  const f = form.value!;
  if (confirm(`Delete the reading of ${fmtDate(f.date)}?`)) run(() => api(`/roastery/gas/${f.id}`, { method: 'DELETE' }));
}
const unitLabel: Record<string, string> = { kg: 'kg', L: 'litres', '%': '% of the tank', cylinders: 'cylinders' };
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
      <div class="card card-pad col-span-2 flex min-h-[116px] flex-col lg:col-span-1">
        <p class="text-[13px] text-ink-2">Gas available</p>
        <p class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ latest ? amount(latest.amount, latest.unit) : '—' }}</p>
        <div v-if="latest?.unit === '%'" class="mt-3 h-2 rounded-full bg-raised"><div class="h-2 rounded-full bg-good" :style="{ width: `${latest.amount}%` }" /></div>
        <p class="mt-auto pt-2 text-[13px] text-ink-3">{{ latest ? `Read on ${fmtDate(latest.date)}${latest.created_by_name ? ` by ${latest.created_by_name}` : ''}` : 'No reading yet' }}</p>
      </div>
      <div class="card card-pad flex min-h-[116px] flex-col">
        <p class="text-[13px] text-ink-2">Since the reading before</p>
        <p class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ latest?.change != null ? signed(latest.change, latest.unit) : '—' }}</p>
        <p class="mt-auto pt-2 text-[13px] text-ink-3">{{ latest?.change != null ? (latest.change > 0 ? 'Refilled' : latest.change < 0 ? 'Used' : 'No change') : 'Needs two readings' }}</p>
      </div>
      <StatCard label="Last reading" :value="daysAgo" :unit="daysAgo === 1 ? 'day ago' : 'days ago'" :detail="latest ? fmtDate(latest.date) : 'Add the first reading'" />
    </div>

    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="text-[17px] font-medium">Readings</h2>
      <button class="btn" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add reading</button>
    </div>
    <section class="card relative overflow-x-auto">
      <table class="table min-w-[640px] text-[13px]">
        <thead>
          <tr><th>Date</th><th class="num">Available</th><th class="num">Change</th><th>Note</th><th>By</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
        </thead>
        <tbody>
          <tr v-for="r in readings" :key="r.id">
            <td class="whitespace-nowrap text-ink-2">{{ fmtDate(r.date) }}</td>
            <td class="num text-sm font-medium">{{ amount(r.amount, r.unit) }}</td>
            <td class="num" :class="r.change != null && r.change > 0 ? 'text-good' : 'text-ink-2'">{{ r.change != null ? signed(r.change, r.unit) : '—' }}</td>
            <td class="whitespace-normal">{{ r.note }}</td>
            <td class="text-ink-2">{{ r.created_by_name ?? '' }}</td>
            <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit the reading of ${fmtDate(r.date)}`" @click="open(r)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!readings.length">
            <td colspan="6" class="text-ink-3">No readings yet. Add how much gas the roastery has now.</td>
          </tr>
        </tbody>
      </table>
    </section>
  </template>

  <Modal v-if="form" :title="form.id ? 'Edit reading' : 'Add gas reading'" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="gd">Date</label><input id="gd" v-model="form.date" class="input" type="date" required :max="form.max" /></div>
      <div class="grid grid-cols-2 gap-x-3">
        <div class="field"><label class="label" for="ga">Available</label><input id="ga" v-model="form.amount" class="input tabular-nums" type="number" required min="0" :max="form.unit === '%' ? 100 : undefined" step="any" inputmode="decimal" /></div>
        <div class="field">
          <label class="label" for="gu">Counted in</label>
          <select id="gu" v-model="form.unit" class="input"><option v-for="u in GAS_UNITS" :key="u" :value="u">{{ unitLabel[u] }}</option></select>
        </div>
      </div>
      <div class="field"><label class="label" for="gn">Note</label><input id="gn" v-model="form.note" class="input" maxlength="300" placeholder="Optional, for example Tank refilled" /></div>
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
