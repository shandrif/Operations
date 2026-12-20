<script setup lang="ts">
// Gas availability: each tank's gas in % full, with a low level per tank. A tank below its low level shows as low.
import { computed, ref } from 'vue';
import { Pencil, Plus, Settings2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmtDate, saudiNow } from '@/format';
import { gasHistory, isLow, latestByTank } from '../../../worker/gas';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import type { GasData, GasReadingRow, GasTank } from './types';

const { data, error, reload } = useLoad(() => api<GasData>('/roastery/gas'));
const tanks = computed(() => data.value?.tanks ?? []);
const activeTanks = computed(() => tanks.value.filter((t) => t.active));
const tankById = computed(() => new Map(tanks.value.map((t) => [t.id, t])));
const readings = computed(() => gasHistory(data.value?.readings ?? []));
const latest = computed(() => latestByTank(data.value?.readings ?? []));
const low = computed(() => activeTanks.value.filter((t) => latest.value.has(t.id) && isLow(latest.value.get(t.id)!.pct, t.low_pct)));

// Up to 2 decimals, as typed, without trailing zeros
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const pct = (n: number) => `${nf.format(n)}%`;
const signed = (n: number) => (n > 0 ? `+${pct(n)}` : pct(n));
const readingLow = (r: GasReadingRow) => isLow(r.pct, tankById.value.get(r.tank_id)?.low_pct);

async function run(errRef: { value: string | null }, busyRef: { value: boolean }, fn: () => Promise<unknown>) {
  busyRef.value = true;
  errRef.value = null;
  try {
    await fn();
    return true;
  } catch (e) {
    errRef.value = (e as Error).message;
    return false;
  } finally {
    busyRef.value = false;
  }
}

// ---------- add readings (one date, a % per tank) or edit one reading ----------
interface AddForm { kind: 'add'; date: string; note: string; pct: Record<number, string | number>; max: string }
interface EditForm { kind: 'edit'; id: number; date: string; tank_id: number; pct: string | number; note: string; max: string }
const form = ref<AddForm | EditForm | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);
function openAdd() {
  formError.value = null;
  const max = saudiNow().slice(0, 10);
  form.value = { kind: 'add', date: max, note: '', pct: Object.fromEntries(activeTanks.value.map((t) => [t.id, ''])), max };
}
function openEdit(r: GasReadingRow) {
  formError.value = null;
  form.value = { kind: 'edit', id: r.id, date: r.date, tank_id: r.tank_id, pct: r.pct, note: r.note, max: saudiNow().slice(0, 10) };
}
const filledIn = (f: AddForm) => Object.entries(f.pct).filter(([, v]) => String(v) !== '');
async function save() {
  const f = form.value!;
  const ok = await run(formError, busy, () => {
    if (f.kind === 'edit') return api(`/roastery/gas/${f.id}`, { method: 'PATCH', body: { date: f.date, tank_id: f.tank_id, pct: f.pct === '' ? null : Number(f.pct), note: f.note } });
    const list = filledIn(f).map(([id, v]) => ({ tank_id: Number(id), pct: Number(v) }));
    if (!list.length) throw new Error('Enter the gas for at least one tank.');
    return api('/roastery/gas', { body: { date: f.date, note: f.note, readings: list } });
  });
  if (ok) {
    form.value = null;
    await reload();
  }
}
async function remove() {
  const f = form.value as EditForm;
  if (!confirm(`Delete the ${tankById.value.get(f.tank_id)?.name ?? ''} reading of ${fmtDate(f.date)}?`)) return;
  if (await run(formError, busy, () => api(`/roastery/gas/${f.id}`, { method: 'DELETE' }))) {
    form.value = null;
    await reload();
  }
}
// Live hint while typing: shows when a typed % is below that tank's low level.
const typedLow = (t: GasTank, v: string | number) => String(v) !== '' && isLow(Number(v), t.low_pct);

// ---------- tanks ----------
interface TankForm { id: number; name: string; low_pct: string | number; active: boolean }
const tankForms = ref<TankForm[] | null>(null);
// What each tank looked like when loaded or last saved, so Save sends only rows that changed since.
let tankSaved = new Map<number, string>();
const tankError = ref<string | null>(null);
const tankBusy = ref(false);
function openTanks() {
  tankError.value = null;
  tankForms.value = tanks.value.map((t) => ({ id: t.id, name: t.name, low_pct: t.low_pct == null ? '' : String(t.low_pct), active: !!t.active }));
  tankSaved = new Map(tankForms.value.map((t) => [t.id, norm(t)]));
}
// Number boxes hand back numbers once typed in; compare 8 and "8" as the same.
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));
async function saveTanks() {
  let wrote = false;
  const ok = await run(tankError, tankBusy, async () => {
    for (const t of tankForms.value!) {
      if (t.id ? tankSaved.get(t.id) === norm(t) : !t.name.trim()) continue;
      const body = { name: t.name, low_pct: t.low_pct === '' ? null : Number(t.low_pct), active: t.active };
      if (t.id) await api(`/roastery/gas-tanks/${t.id}`, { method: 'PATCH', body });
      else t.id = (await api<{ tank: { id: number } }>('/roastery/gas-tanks', { body })).tank.id;
      wrote = true;
      tankSaved.set(t.id, norm(t)); // only this row: a later failure leaves the rest to be sent again
    }
  });
  if (ok) tankForms.value = null;
  if (wrote) await reload();
}
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-[17px] font-medium">Gas by tank</h2>
      <div class="flex gap-2">
        <button class="btn btn-quiet" @click="openTanks"><Settings2 :size="16" :stroke-width="1.5" />Tanks</button>
        <button class="btn" :disabled="!activeTanks.length" @click="openAdd"><Plus :size="16" :stroke-width="1.5" />Add reading</button>
      </div>
    </div>

    <p v-if="low.length" class="notice mb-4 border-bad/30 bg-bad-soft text-bad" role="alert">
      Low gas: {{ low.map((t) => `${t.name} at ${pct(latest.get(t.id)!.pct)}`).join(', ') }}. {{ low.length === 1 ? 'It is' : 'They are' }} below the low level set for {{ low.length === 1 ? 'that tank' : 'those tanks' }}.
    </p>

    <div class="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div v-for="t in activeTanks" :key="t.id" class="card card-pad flex min-h-[132px] flex-col" :class="latest.get(t.id) && isLow(latest.get(t.id)!.pct, t.low_pct) ? 'border-bad/40' : ''">
        <div class="flex items-center justify-between gap-2">
          <p class="text-[13px] text-ink-2">{{ t.name }}</p>
          <span v-if="latest.get(t.id) && isLow(latest.get(t.id)!.pct, t.low_pct)" class="badge badge-bad">Low gas</span>
        </div>
        <template v-if="latest.get(t.id)">
          <p class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="isLow(latest.get(t.id)!.pct, t.low_pct) ? 'text-bad' : ''">{{ pct(latest.get(t.id)!.pct) }}</p>
          <div class="relative mt-3 h-2 rounded-full bg-raised">
            <div class="h-2 rounded-full" :class="isLow(latest.get(t.id)!.pct, t.low_pct) ? 'bg-bad' : 'bg-good'" :style="{ width: `${latest.get(t.id)!.pct}%` }" />
            <div v-if="t.low_pct != null" class="absolute -top-1 h-4 w-px bg-ink-3" :style="{ left: `${t.low_pct}%` }" :title="`Low below ${pct(t.low_pct)}`" />
          </div>
          <p class="mt-auto pt-2 text-[13px] text-ink-3">
            {{ fmtDate(latest.get(t.id)!.date) }}<template v-if="latest.get(t.id)!.change != null"> · {{ signed(latest.get(t.id)!.change!) }} since last</template>
            <template v-if="t.low_pct != null"> · low below {{ pct(t.low_pct) }}</template>
          </p>
        </template>
        <p v-else class="mt-auto pt-2 text-[13px] text-ink-3">No reading yet<template v-if="t.low_pct != null"> · low below {{ pct(t.low_pct) }}</template></p>
      </div>
      <p v-if="!activeTanks.length" class="card card-pad text-ink-2">No tanks yet. Add one under Tanks.</p>
    </div>

    <h2 class="mb-3 text-[17px] font-medium">Readings</h2>
    <section class="card relative overflow-x-auto">
      <table class="table min-w-[640px] text-[13px]">
        <thead>
          <tr><th>Date</th><th>Tank</th><th class="num">Gas</th><th class="num">Change</th><th>Note</th><th>By</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
        </thead>
        <tbody>
          <tr v-for="r in readings" :key="r.id">
            <td class="whitespace-nowrap text-ink-2">{{ fmtDate(r.date) }}</td>
            <td class="whitespace-nowrap">{{ tankById.get(r.tank_id)?.name }}</td>
            <td class="num whitespace-nowrap text-sm font-medium" :class="readingLow(r) ? 'text-bad' : ''">
              <span v-if="readingLow(r)" class="badge badge-bad mr-2 font-normal">Low</span>{{ pct(r.pct) }}
            </td>
            <td class="num" :class="r.change != null && r.change > 0 ? 'text-good' : 'text-ink-2'">{{ r.change != null ? signed(r.change) : '—' }}</td>
            <td class="whitespace-normal">{{ r.note }}</td>
            <td class="text-ink-2">{{ r.created_by_name ?? '' }}</td>
            <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit the ${tankById.get(r.tank_id)?.name} reading of ${fmtDate(r.date)}`" @click="openEdit(r)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!readings.length">
            <td colspan="7" class="text-ink-3">No readings yet. Add how full each tank is now.</td>
          </tr>
        </tbody>
      </table>
    </section>
  </template>

  <Modal v-if="form" :title="form.kind === 'edit' ? 'Edit reading' : 'Add gas reading'" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="gd">Date</label><input id="gd" v-model="form.date" class="input" type="date" required :max="form.max" /></div>
      <template v-if="form.kind === 'add'">
        <p class="label mb-2">How full is each tank</p>
        <div v-for="t in activeTanks" :key="t.id" class="mb-3 grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3">
          <label :for="`gp${t.id}`" class="text-sm">{{ t.name }}<span v-if="typedLow(t, form.pct[t.id])" class="badge badge-bad ml-2">Low gas</span></label>
          <div class="relative">
            <input :id="`gp${t.id}`" v-model="form.pct[t.id]" class="input pr-8 text-right tabular-nums" :class="typedLow(t, form.pct[t.id]) ? 'border-bad text-bad' : ''" type="number" min="0" max="100" step="any" inputmode="decimal" />
            <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-3">%</span>
          </div>
        </div>
        <p class="hint mb-4">Leave a tank empty if it was not read</p>
      </template>
      <div v-else class="grid grid-cols-2 gap-x-3">
        <div class="field">
          <label class="label" for="gt">Tank</label>
          <select id="gt" v-model="form.tank_id" class="input"><option v-for="t in tanks" :key="t.id" :value="t.id">{{ t.name }}</option></select>
        </div>
        <div class="field">
          <label class="label" for="ge">Gas</label>
          <div class="relative">
            <input id="ge" v-model="form.pct" class="input pr-8 text-right tabular-nums" type="number" required min="0" max="100" step="any" inputmode="decimal" />
            <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-3">%</span>
          </div>
        </div>
      </div>
      <div class="field"><label class="label" for="gn">Note</label><input id="gn" v-model="form.note" class="input" maxlength="300" placeholder="Optional, for example Tank refilled" /></div>
      <div class="flex items-center justify-between gap-2">
        <button v-if="form.kind === 'edit'" type="button" class="btn btn-quiet text-bad" :disabled="busy" @click="remove">Delete</button>
        <span v-else />
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
          <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
    </form>
  </Modal>

  <Modal v-if="tankForms" title="Tanks" @close="tankForms = null">
    <form @submit.prevent="saveTanks">
      <ErrorBox :error="tankError" />
      <p class="mb-4 text-[13px] text-ink-2">A tank shows as low gas when a reading is below its low level. Leave the low level empty to never flag that tank.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[420px] text-[13px]">
          <thead><tr><th>Name</th><th class="w-32 num">Low below %</th><th class="w-16">In use</th></tr></thead>
          <tbody>
            <tr v-for="(t, i) in tankForms" :key="t.id || `new${i}`">
              <td><input v-model="t.name" class="input h-8" maxlength="60" :required="!!t.id" aria-label="Tank name" /></td>
              <td><input v-model="t.low_pct" class="input h-8 text-right tabular-nums" type="number" min="0" max="100" step="any" inputmode="decimal" aria-label="Low level in %" /></td>
              <td><input v-model="t.active" type="checkbox" class="h-4 w-4 accent-ink" aria-label="In use" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-quiet btn-sm mt-3" @click="tankForms.push({ id: 0, name: '', low_pct: '20', active: true })"><Plus :size="16" :stroke-width="1.5" />Add tank</button>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="tankForms = null">Cancel</button>
        <button class="btn" :disabled="tankBusy">{{ tankBusy ? 'Saving…' : 'Save tanks' }}</button>
      </div>
    </form>
  </Modal>
</template>
