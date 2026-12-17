<script setup lang="ts">
// One day of roasting: each machine's hours and batches, with kg per machine hour and per labour hour for every batch.
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Copy, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDate, todayLocal, weekday } from '@/format';
import { batchRates, summarise } from '../../../worker/batches-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import type { BatchData, RoastMachine } from './types';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ 'update:date': [string] }>();
const day = computed({ get: () => props.date, set: (v) => v && emit('update:date', v) });

const { data, error, reload } = useLoad(() => api<BatchData>(`/roastery/batches?from=${day.value}&to=${day.value}`), [day]);
// The form only shows once the data for the chosen day has arrived, so old drafts are never edited or saved under a new date.
const loaded = computed(() => data.value?.from ?? null);
const ready = computed(() => !!data.value && loaded.value === day.value);

// Inputs start as strings so an empty box stays empty instead of turning into 0. Number boxes hand back numbers once
// typed in, so comparisons go through norm(), which treats 8 and "8" as the same.
type Num = string | number;
// A saved batch keeps the minutes and staff it was saved with. A new batch (fresh) takes the machine's current
// standard until it is saved: its staff, and its minutes when the box is left empty. Staff is not typed on the row.
interface RowDraft { bean: string; green_kg: Num; roasted_kg: Num; minutes: Num; staff: number | null; fresh: boolean; rejected: boolean; note: string }
interface MachineDraft { planned_hours: Num; running_hours: Num; downtime_hours: Num; downtime_reason: string; batches: RowDraft[]; updated_at: string | null }
const s = (v: number | null | undefined) => (v == null ? '' : String(v));
const n = (v: Num) => (v === '' || v == null ? null : Number(v));
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));

const drafts = ref<Record<number, MachineDraft>>({});
const original = ref<{ d: Record<number, MachineDraft> } | null>(null);

// After the machine list changes, the day reloads but keeps what the user has typed on that day.
let keepFor: string | null = null;
let loadedDraftsFor: string | null = null;
watch(data, (d) => {
  if (!d) return;
  const next: Record<number, MachineDraft> = {};
  for (const m of d.machines) {
    const md = d.machine_days.find((x) => x.machine_id === m.id);
    next[m.id] = {
      planned_hours: s(md?.planned_hours),
      running_hours: s(md?.running_hours),
      downtime_hours: s(md?.downtime_hours),
      downtime_reason: md?.downtime_reason ?? '',
      updated_at: md?.updated_at ?? null,
      batches: d.batches
        .filter((b) => b.machine_id === m.id)
        .map((b) => ({ bean: b.bean, green_kg: s(b.green_kg), roasted_kg: s(b.roasted_kg), minutes: s(b.minutes), staff: b.staff, fresh: false, rejected: !!b.rejected, note: b.note })),
    };
  }
  const prev = original.value;
  const keep = keepFor !== null && keepFor === d.from && prev && loadedDraftsFor === d.from;
  keepFor = null;
  original.value = JSON.parse(JSON.stringify({ d: next }));
  // Only what the user actually changed is kept; everything else takes the fresh values and stamps.
  if (keep) {
    for (const [id, dr] of Object.entries(drafts.value)) if (next[Number(id)] && norm(dr) !== norm(prev.d[Number(id)])) next[Number(id)] = dr;
  }
  drafts.value = next;
  loadedDraftsFor = d.from;
});
const dirty = computed(() => ready.value && !!original.value && norm({ d: drafts.value }) !== norm(original.value));
function refresh() {
  keepFor = day.value;
  return reload();
}

// Machines shown: active ones, plus any inactive machine that has something on this day.
const machines = computed<RoastMachine[]>(() =>
  (data.value?.machines ?? []).filter((m) => {
    const dr = drafts.value[m.id];
    return m.active || (dr && (dr.batches.length || dr.running_hours || dr.planned_hours));
  }),
);

function addBatch(id: number, repeat = false) {
  const m = data.value!.machines.find((x) => x.id === id);
  const list = drafts.value[id].batches;
  const last = list[list.length - 1];
  // A repeat is a new batch on today's standard: it copies minutes typed on an unsaved row, never a saved batch's basis.
  list.push(
    repeat && last
      ? { ...last, minutes: last.fresh ? last.minutes : '', staff: null, roasted_kg: '', fresh: true, rejected: false, note: '' }
      : { bean: '', green_kg: '', roasted_kg: '', minutes: '', staff: null, fresh: true, rejected: false, note: '' },
  );
}
/** The minutes a row is saved with: typed, else the machine's standard for a new batch, else empty. */
const rowMinutes = (m: RoastMachine | undefined, b: RowDraft) => n(b.minutes) ?? (b.fresh ? m?.minutes_per_batch ?? null : null);
/** The staff a row is saved with: the machine's current standard for a new batch, else what the batch was saved with. */
const rowStaff = (m: RoastMachine | undefined, b: RowDraft) => (b.fresh ? m?.staff ?? null : b.staff);
// Rows left completely empty are not batches: they are dropped on save and left out of the figures.
const filled = (b: RowDraft) => !!(b.bean.trim() || String(b.green_kg) !== '' || String(b.roasted_kg) !== '' || b.note.trim());
const loss = (r: RowDraft) => {
  const g = n(r.green_kg);
  const o = n(r.roasted_kg);
  return g && o != null ? ((g - o) / g) * 100 : null;
};

const toBatch = (m: RoastMachine | undefined, machine_id: number, b: RowDraft) => ({ date: day.value, machine_id, bean: b.bean, green_kg: n(b.green_kg), roasted_kg: n(b.roasted_kg), minutes: rowMinutes(m, b), staff: rowStaff(m, b), rejected: b.rejected ? 1 : 0 });
const rates = (m: RoastMachine, b: RowDraft) => batchRates(toBatch(m, m.id, b));
const one = (v: number | null) => (v == null ? '' : fmt(v, 1));

// The day's KPIs, worked out live from what is on screen.
const kpis = computed(() => {
  const ms = data.value?.machines ?? [];
  const date = day.value;
  return summarise(
    ms,
    ms.map((m) => ({ date, machine_id: m.id, planned_hours: n(drafts.value[m.id]?.planned_hours ?? ''), running_hours: n(drafts.value[m.id]?.running_hours ?? ''), downtime_hours: n(drafts.value[m.id]?.downtime_hours ?? '') })),
    ms.flatMap((m) =>
      (drafts.value[m.id]?.batches ?? []).filter(filled).map((b) => toBatch(m, m.id, b)),
    ),
  );
});
const machineKpis = (id: number) => kpis.value.machines.find((m) => m.machine_id === id);

const busy = ref(false);
const saveError = ref<string | null>(null);
const saved = ref(false);
async function save() {
  const d = loaded.value!;
  // Hold on to this day's drafts: nothing that loads meanwhile can swap them for another day's.
  const current = drafts.value;
  busy.value = true;
  saveError.value = null;
  saved.value = false;
  try {
    const before = original.value!;
    for (const m of data.value!.machines) {
      const dr = current[m.id];
      if (!dr || norm(dr) === norm(before.d[m.id])) continue;
      const res = await api<{ updated_at: string }>(`/roastery/batches/${d}/${m.id}`, {
        method: 'PUT',
        body: {
          planned_hours: n(dr.planned_hours),
          running_hours: n(dr.running_hours),
          downtime_hours: n(dr.downtime_hours),
          downtime_reason: dr.downtime_reason,
          updated_at: dr.updated_at,
          batches: dr.batches
            .filter(filled)
            .map((b) => ({ bean: b.bean, green_kg: n(b.green_kg), roasted_kg: n(b.roasted_kg), minutes: rowMinutes(m, b), staff: rowStaff(m, b), rejected: b.rejected, note: b.note })),
        },
      });
      // A later failure must not resend this machine with a stale stamp.
      dr.updated_at = res.updated_at;
      before.d[m.id] = JSON.parse(JSON.stringify(dr));
    }
    await reload();
    saved.value = true;
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function go(d: string) {
  if (busy.value || !d) return;
  if (dirty.value && !confirm('You have unsaved changes on this day. Leave without saving?')) return;
  saved.value = false;
  keepFor = null;
  day.value = d;
}
defineExpose({ dirty, refresh, go });
const today = todayLocal();
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <button class="btn btn-quiet btn-icon" aria-label="Previous day" :disabled="busy" @click="go(addDays(day, -1))"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <input :value="day" class="input h-9 w-40" type="date" aria-label="Day" :disabled="busy" @change="go(($event.target as HTMLInputElement).value)" />
    <button class="btn btn-quiet btn-icon" aria-label="Next day" :disabled="busy" @click="go(addDays(day, 1))"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    <p class="ml-1 text-ink-2">{{ weekday(day) }}, {{ fmtDate(day) }}</p>
    <button v-if="day !== today" class="btn btn-quiet btn-sm" @click="go(today)">Today</button>
  </div>

  <template v-if="ready">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Roasted" :value="kpis.total.roasted_kg" :decimals="1" unit="kg" :detail="`${kpis.total.batches} ${kpis.total.batches === 1 ? 'batch' : 'batches'}${kpis.total.rejected ? `, ${kpis.total.rejected} rejected` : ''}`" />
      <StatCard label="Kg per machine hour" :value="kpis.total.kg_per_machine_hour" :decimals="1" :detail="`${fmt(kpis.total.batch_hours, 1)} hours of roasting`" />
      <StatCard label="Kg per labour hour" :value="kpis.total.kg_per_labour_hour" :decimals="1" :detail="`${fmt(kpis.total.labour_hours, 1)} labour hours (roasting time × staff)`" />
      <StatCard label="Capacity used" :value="kpis.total.utilisation_pct" :decimals="0" unit="%" detail="Roasting time against planned hours" />
    </div>

    <fieldset :disabled="busy" class="m-0 min-w-0 border-0 p-0">
    <p v-if="!machines.length" class="card card-pad mb-4 text-ink-2">No machines yet. Add one under Machines.</p>

    <section v-for="m in machines" :key="m.id" class="card mb-4">
      <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
        <h3 class="text-[15px] font-semibold">{{ m.name }}</h3>
        <p class="text-[13px] text-ink-3 tabular-nums">
          <template v-for="(t, i) in [m.batch_capacity_kg ? `${fmt(m.batch_capacity_kg, 0)} kg a batch` : '', m.minutes_per_batch ? `${fmt(m.minutes_per_batch, 0)} min a batch` : '', m.staff ? `${fmt(m.staff, 0)} staff` : ''].filter(Boolean)" :key="t"><template v-if="i"> · </template>{{ t }}</template>
          <template v-if="!m.minutes_per_batch || !m.staff"><template v-if="m.batch_capacity_kg || m.minutes_per_batch || m.staff"> · </template>Set {{ !m.minutes_per_batch && !m.staff ? 'minutes a batch and staff' : !m.staff ? 'staff' : 'minutes a batch' }} under Machines</template>
        </p>
      </div>
      <div class="grid grid-cols-3 gap-3 px-5 pt-4 sm:grid-cols-[repeat(3,120px)_1fr]">
        <div class="field mb-0"><label class="label" :for="`ph${m.id}`">Planned hours</label><input :id="`ph${m.id}`" v-model="drafts[m.id].planned_hours" class="input h-9 text-right tabular-nums" type="number" min="0" max="24" step="any" inputmode="decimal" /></div>
        <div class="field mb-0"><label class="label" :for="`rh${m.id}`">Running hours</label><input :id="`rh${m.id}`" v-model="drafts[m.id].running_hours" class="input h-9 text-right tabular-nums" type="number" min="0" max="24" step="any" inputmode="decimal" /></div>
        <div class="field mb-0"><label class="label" :for="`dh${m.id}`">Downtime hours</label><input :id="`dh${m.id}`" v-model="drafts[m.id].downtime_hours" class="input h-9 text-right tabular-nums" type="number" min="0" max="24" step="any" inputmode="decimal" /></div>
        <div class="field col-span-3 mb-0 sm:col-span-1"><label class="label" :for="`dr${m.id}`">Downtime reason</label><input :id="`dr${m.id}`" v-model="drafts[m.id].downtime_reason" class="input h-9" maxlength="300" placeholder="Optional" /></div>
      </div>

      <div class="relative overflow-x-auto px-2 pt-2">
        <table class="table min-w-[980px] text-[13px]">
          <thead>
            <tr>
              <th class="w-10 num">#</th>
              <th>Bean</th>
              <th class="w-28 num">Green kg</th>
              <th class="w-28 num">Roasted kg</th>
              <th class="w-20 num">Loss</th>
              <th class="w-24 num">Minutes</th>
              <th class="w-24 num">Kg / machine h</th>
              <th class="w-24 num">Kg / labour h</th>
              <th class="w-20">Rejected</th>
              <th>Note</th>
              <th class="w-10"><span class="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(b, i) in drafts[m.id].batches" :key="i">
              <td class="num text-ink-3">{{ i + 1 }}</td>
              <td><input v-model="b.bean" class="input h-8 min-w-[180px]" list="batch-beans" maxlength="120" :aria-label="`Bean, batch ${i + 1}`" /></td>
              <td><input v-model="b.green_kg" class="input h-8 min-w-[88px] text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" :aria-label="`Green kg, batch ${i + 1}`" /></td>
              <td><input v-model="b.roasted_kg" class="input h-8 min-w-[88px] text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" :aria-label="`Roasted kg, batch ${i + 1}`" /></td>
              <td class="num text-ink-2">{{ loss(b) == null ? '' : `${fmt(loss(b), 1)}%` }}</td>
              <td><input v-model="b.minutes" class="input h-8 min-w-[72px] text-right tabular-nums" type="number" min="0" max="600" step="any" inputmode="decimal" :placeholder="b.fresh && m.minutes_per_batch ? String(m.minutes_per_batch) : ''" :aria-label="`Minutes, batch ${i + 1}`" /></td>
              <td class="num">{{ one(rates(m, b).kg_per_machine_hour) }}</td>
              <td class="num" :title="rates(m, b).staff ? `${fmt(rates(m, b).staff!, 0)} staff` : 'No staff recorded for this batch'">{{ one(rates(m, b).kg_per_labour_hour) }}</td>
              <td><input v-model="b.rejected" type="checkbox" class="h-4 w-4 accent-ink" :aria-label="`Rejected, batch ${i + 1}`" /></td>
              <td><input v-model="b.note" class="input h-8 min-w-[140px]" maxlength="300" :aria-label="`Note, batch ${i + 1}`" /></td>
              <td>
                <button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Remove batch ${i + 1}`" @click="drafts[m.id].batches.splice(i, 1)"><Trash2 :size="16" :stroke-width="1.5" /></button>
              </td>
            </tr>
            <tr v-if="!drafts[m.id].batches.length">
              <td colspan="11" class="text-ink-3">No batches on this machine</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap items-center gap-2 px-5 py-4">
        <button class="btn btn-quiet btn-sm" @click="addBatch(m.id)"><Plus :size="16" :stroke-width="1.5" />Add batch</button>
        <button v-if="drafts[m.id].batches.length" class="btn btn-quiet btn-sm" @click="addBatch(m.id, true)"><Copy :size="16" :stroke-width="1.5" />Repeat last batch</button>
        <p v-if="machineKpis(m.id)?.batches" class="ml-auto text-[13px] text-ink-2 tabular-nums">
          {{ machineKpis(m.id)!.batches }} {{ machineKpis(m.id)!.batches === 1 ? 'batch' : 'batches' }} · {{ fmt(machineKpis(m.id)!.roasted_kg, 1) }} kg roasted
          <template v-if="machineKpis(m.id)!.kg_per_machine_hour != null"> · {{ fmt(machineKpis(m.id)!.kg_per_machine_hour, 1) }} kg per machine hour</template>
          <template v-if="machineKpis(m.id)!.kg_per_labour_hour != null"> · {{ fmt(machineKpis(m.id)!.kg_per_labour_hour, 1) }} kg per labour hour</template>
        </p>
      </div>
    </section>

    </fieldset>

    <datalist id="batch-beans"><option v-for="b in data?.beans ?? []" :key="b" :value="b" /></datalist>

    <ErrorBox :error="saveError" />
    <div class="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-3 bg-page px-1 py-3">
      <p v-if="saved && !dirty" class="text-[13px] text-good">Saved</p>
      <p v-else-if="dirty" class="text-[13px] text-ink-3">Unsaved changes</p>
      <button class="btn" :disabled="busy || !dirty" @click="save">{{ busy ? 'Saving…' : 'Save day' }}</button>
    </div>
  </template>
</template>
