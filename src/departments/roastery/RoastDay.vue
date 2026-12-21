<script setup lang="ts">
// One day of roasting, like a row of the PRODUCTION UPDATES sheet: batches of each blend, the rejection and a note.
// Kg comes from each blend's kg a batch, which can be changed for the day, as the sheet's formula could.
import { computed, nextTick, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDate, todayLocal, weekday } from '@/format';
import { GROUP_LABEL, lineKg, summarise } from '../../../worker/roast-calc';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import type { RoastBlend, RoastData } from './types';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ 'update:date': [string] }>();
const day = computed({ get: () => props.date, set: (v) => v && emit('update:date', v) });
const today = todayLocal();

const { data, error, reload } = useLoad(() => api<RoastData>(`/roastery/roast?from=${day.value}&to=${day.value}`), [day]);
// The form only shows once the chosen day has arrived, so a draft is never saved under another date.
const ready = computed(() => !!data.value && data.value.from === day.value);

// Inputs start as strings so an empty box stays empty. Number boxes hand back numbers once typed in, so comparisons
// go through norm(), which treats 8 and "8" as the same.
type Num = string | number;
interface LineDraft { batches: Num; green: Num; roasted: Num }
interface Draft { lines: Record<number, LineDraft>; rejection: Num; note: string; updated_at: string | null }
const s = (v: number | null | undefined) => (v == null ? '' : String(v));
const n = (v: Num) => (v === '' || v == null ? null : Number(v));
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));

const draft = ref<Draft | null>(null);
let original = '';
watch(data, (d) => {
  if (!d) return;
  const row = d.days.find((x) => x.date === d.from);
  const lines: Record<number, LineDraft> = {};
  // A blend already on the day shows the kg a batch it was saved with; any other blend its current figures.
  for (const b of d.blends) {
    const l = d.lines.find((x) => x.blend_id === b.id);
    lines[b.id] = l ? { batches: s(l.batches), green: s(l.green_per_batch), roasted: s(l.roasted_per_batch) } : { batches: '', green: s(b.green_kg), roasted: s(b.roasted_kg) };
  }
  draft.value = { lines, rejection: s(row?.rejection_kg), note: row?.note ?? '', updated_at: row?.updated_at ?? null };
  original = norm(draft.value);
});
const dirty = computed(() => ready.value && !!draft.value && norm(draft.value) !== original);

// Blends shown: those in use, plus any other blend that is on this day.
const blends = computed<RoastBlend[]>(() => (data.value?.blends ?? []).filter((b) => b.active || n(draft.value?.lines[b.id]?.batches ?? '')));
const roaster = computed(() => new Map((data.value?.machines ?? []).map((m) => [m.id, m])));
const filled = (l: LineDraft) => (n(l.batches) ?? 0) > 0;
const kg = (l: LineDraft) => (filled(l) && n(l.green) && n(l.roasted) ? lineKg({ batches: n(l.batches)!, green_per_batch: n(l.green)!, roasted_per_batch: n(l.roasted)! }) : null);

// The day's figures, worked out live from what is on screen. Minutes and staff: what the line was saved with, or
// for a new line its roaster's current figures, as the API will store them.
const sum = computed(() => {
  const d = data.value;
  const dr = draft.value;
  if (!d || !dr) return null;
  const lines = d.blends
    .filter((b) => filled(dr.lines[b.id]) && n(dr.lines[b.id].green) && n(dr.lines[b.id].roasted))
    .map((b) => {
      const l = dr.lines[b.id];
      const saved = d.lines.find((x) => x.blend_id === b.id);
      const m = b.machine_id ? roaster.value.get(b.machine_id) : undefined;
      return {
        date: day.value,
        blend_id: b.id,
        batches: n(l.batches)!,
        green_per_batch: n(l.green)!,
        roasted_per_batch: n(l.roasted)!,
        minutes: saved ? saved.minutes : m?.minutes_per_batch ?? null,
        staff: saved ? saved.staff : m?.staff ?? null,
      };
    });
  return summarise(d.blends, lines, [{ date: day.value, rejection_kg: n(dr.rejection), note: dr.note }]);
});

const busy = ref(false);
const saveError = ref<string | null>(null);
const saved = ref(false);
async function save() {
  const d = day.value;
  const dr = draft.value!;
  busy.value = true;
  saveError.value = null;
  saved.value = false;
  try {
    const lines = blends.value
      .filter((b) => filled(dr.lines[b.id]))
      .map((b) => ({ blend_id: b.id, batches: n(dr.lines[b.id].batches), green_per_batch: n(dr.lines[b.id].green), roasted_per_batch: n(dr.lines[b.id].roasted) }));
    await api(`/roastery/roast/${d}`, { method: 'PUT', body: { rejection_kg: n(dr.rejection), note: dr.note, updated_at: dr.updated_at, lines } });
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
  saveError.value = null;
  day.value = d;
}
// Reload after blends or roasters change, keeping what was typed on the day.
async function refresh() {
  const keep = dirty.value ? draft.value : null;
  const was: Draft | null = keep ? JSON.parse(original) : null;
  await reload();
  await nextTick();
  if (keep && was && draft.value) {
    // Only what was typed goes back; untouched blends take their new figures. The loaded updated_at stays with the
    // typed values, so a save over someone else's newer change is still refused.
    for (const [id, l] of Object.entries(keep.lines)) {
      const cur = draft.value.lines[Number(id)];
      const w = was.lines[Number(id)];
      if (cur && w) for (const k of ['batches', 'green', 'roasted'] as const) if (norm(l[k]) !== norm(w[k])) cur[k] = l[k];
    }
    if (norm(keep.rejection) !== norm(was.rejection)) draft.value.rejection = keep.rejection;
    if (keep.note !== was.note) draft.value.note = keep.note;
    draft.value.updated_at = keep.updated_at;
  }
}
defineExpose({ dirty, refresh, go });
const one = (v: number | null | undefined) => (v == null ? '' : fmt(v, v % 1 ? 1 : 0));
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <button class="btn btn-quiet btn-icon" aria-label="Previous day" :disabled="busy" @click="go(addDays(day, -1))"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <input :value="day" class="input h-9 w-40" type="date" aria-label="Day" :max="today" :disabled="busy" @change="go(($event.target as HTMLInputElement).value)" />
    <button class="btn btn-quiet btn-icon" aria-label="Next day" :disabled="busy || day >= today" @click="go(addDays(day, 1))"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    <p class="ml-1 text-ink-2">{{ weekday(day) }}, {{ fmtDate(day) }}</p>
    <button v-if="day !== today" class="btn btn-quiet btn-sm" @click="go(today)">Today</button>
  </div>

  <template v-if="ready && draft && sum">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Roasted" :value="sum.total.roasted_kg" unit="kg" :detail="`${one(sum.total.batches)} ${sum.total.batches === 1 ? 'batch' : 'batches'}`" />
      <StatCard label="Green used" :value="sum.total.green_in_kg" unit="kg" :detail="sum.total.rejection_kg ? `Includes ${one(sum.total.rejection_kg)} kg rejection` : 'Into the batches'" />
      <StatCard label="Yield" :value="sum.total.yield_pct" :decimals="1" unit="%" detail="Roasted against green used" />
      <StatCard
        label="Kg per machine hour"
        :value="sum.total.kg_per_machine_hour"
        :decimals="1"
        :detail="sum.total.kg_per_labour_hour != null ? `${fmt(sum.total.kg_per_labour_hour, 1)} kg per labour hour` : sum.total.batches && !sum.total.machine_hours ? 'Set each blend\'s roaster under Blends' : 'From each blend\'s roaster'"
      />
    </div>

    <fieldset :disabled="busy" class="m-0 min-w-0 border-0 p-0">
      <section class="card relative mb-4 overflow-x-auto">
        <table class="table min-w-[760px] text-[13px]">
          <thead>
            <tr>
              <th>Blend</th>
              <th class="w-28 num">Batches</th>
              <th class="w-28 num">Green kg a batch</th>
              <th class="w-28 num">Roasted kg a batch</th>
              <th class="w-28 num">Green kg</th>
              <th class="w-28 num">Roasted kg</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in blends" :key="b.id" :class="!filled(draft.lines[b.id]) && 'text-ink-3'">
              <td class="whitespace-nowrap">
                <span :class="filled(draft.lines[b.id]) ? 'text-ink' : 'text-ink-2'">{{ b.name }}</span>
                <span class="ml-2 text-ink-3">{{ GROUP_LABEL[b.grp] }}</span>
              </td>
              <td><input v-model="draft.lines[b.id].batches" class="input h-8 text-right tabular-nums" type="number" min="0" max="1000" step="any" inputmode="decimal" :aria-label="`Batches of ${b.name}`" /></td>
              <td><input v-model="draft.lines[b.id].green" class="input h-8 text-right tabular-nums" type="number" min="0" max="1000" step="any" inputmode="decimal" :required="filled(draft.lines[b.id])" :aria-label="`Green kg a batch of ${b.name}`" /></td>
              <td><input v-model="draft.lines[b.id].roasted" class="input h-8 text-right tabular-nums" type="number" min="0" max="1000" step="any" inputmode="decimal" :required="filled(draft.lines[b.id])" :aria-label="`Roasted kg a batch of ${b.name}`" /></td>
              <td class="num">{{ one(kg(draft.lines[b.id])?.green_kg) }}</td>
              <td class="num font-medium text-ink">{{ one(kg(draft.lines[b.id])?.roasted_kg) }}</td>
            </tr>
            <tr v-if="!blends.length"><td colspan="6" class="text-ink-3">No blends yet. Add them under Blends.</td></tr>
          </tbody>
          <tfoot>
            <tr class="font-medium">
              <td class="border-t border-line-strong">Total</td>
              <td class="num border-t border-line-strong">{{ one(sum.total.batches) }}</td>
              <td class="border-t border-line-strong" colspan="2" />
              <td class="num border-t border-line-strong">{{ one(sum.total.green_kg) }}</td>
              <td class="num border-t border-line-strong">{{ one(sum.total.roasted_kg) }}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      <div class="card card-pad mb-4 grid gap-x-4 sm:grid-cols-[180px_1fr]">
        <div class="field mb-0">
          <label class="label" for="rj">Rejection kg</label>
          <input id="rj" v-model="draft.rejection" class="input text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" />
          <p class="hint">Green kg lost, added to green used</p>
        </div>
        <div class="field mb-0"><label class="label" for="nt">Note</label><input id="nt" v-model="draft.note" class="input" maxlength="300" placeholder="Optional" /></div>
      </div>
    </fieldset>

    <ErrorBox :error="saveError" />
    <div class="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-3 bg-page px-1 py-3">
      <p v-if="saved && !dirty" class="text-[13px] text-good">Saved</p>
      <p v-else-if="dirty" class="text-[13px] text-ink-3">Unsaved changes</p>
      <button class="btn" :disabled="busy || !dirty" @click="save">{{ busy ? 'Saving…' : 'Save day' }}</button>
    </div>
  </template>
</template>
