<script setup lang="ts">
// One day of the month's sheet as a form: batches of each blend, REJECTION and NOTE. IN KG ROASTED and GREEN are the
// sheet's own formulas for that row, worked out as you type. Each shift types its own figures and the day adds them up.
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Split } from 'lucide-vue-next';
import { api } from '@/api';
import { addDays, fmtDay, saudiNow } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import { addr, cellInput, evaluate, type Cell, type SheetData } from '../../../worker/sheet';
import { hasShifts, shiftAt, shiftInput, shiftTotal, valueOf, type Layout, type Shift, type SheetCol } from '../../../worker/roast-sheet';

const props = defineProps<{ month: string; data: SheetData; layout: Layout }>();
const date = defineModel<string>('date', { required: true });
const emit = defineEmits<{ saved: [] }>();

const day = computed(() => props.layout.days.find((d) => d.date === date.value) ?? null);
const at = (c: SheetCol) => addr(c.col, day.value!.row);
const isFormula = (c: SheetCol) => props.data.cells[at(c)]?.f != null;
// Everything on the row that is typed in the sheet is typed here; formula cells are worked out.
const inputs = computed(() => (day.value ? props.layout.cols.filter((c) => !isFormula(c)) : []));
const blends = computed(() => inputs.value.filter((c) => c.kind === 'blend'));
const others = computed(() => inputs.value.filter((c) => c.kind !== 'blend' && c.kind !== 'note'));
const notes = computed(() => inputs.value.filter((c) => c.kind === 'note'));
const worked = computed(() => (day.value ? props.layout.cols.filter((c) => isFormula(c)) : []));

// ---------- shifts ----------
const SHIFTS: { key: Shift; label: string }[] = [{ key: 'day', label: 'Day shift' }, { key: 'night', label: 'Night shift' }];
const shift = ref<Shift>(shiftAt(saudiNow()).shift);
const other = computed(() => SHIFTS.find((x) => x.key !== shift.value)!);
const hours = computed(() =>
  shift.value === 'day' ? `${fmtDay(date.value)}, 05:00 to 17:00` : `${fmtDay(date.value)} 17:00 to ${fmtDay(addDays(date.value, 1))} 05:00`,
);
// Days filled in before there were shifts keep one figure per blend until someone splits them.
const splitting = ref(false);
const byShift = computed(() => !!day.value && (splitting.value || hasShifts(props.data, day.value.row) || inputs.value.every((c) => !cellInput(props.data.cells[at(c)]))));
watch(day, () => (splitting.value = false));

// What is typed, as text (number boxes hand back numbers; they are compared as text): by cell, or by cell and shift.
const draft = ref<Record<string, string>>({});
const key = (c: SheetCol, s = shift.value) => (byShift.value ? `${at(c)}|${s}` : at(c));
const typed = (k: string) => String(draft.value[k] ?? '').trim();
const stored = (k: string) => {
  const [cell, s] = k.split('|');
  return s ? shiftInput(props.data, cell, s as Shift) : cellInput(props.data.cells[cell]);
};
function reset() {
  const keys = inputs.value.flatMap((c) => (byShift.value ? SHIFTS.map((s) => key(c, s.key)) : [key(c)]));
  draft.value = day.value ? Object.fromEntries(keys.map((k) => [k, stored(k)])) : {};
}
watch([() => props.data, day, byShift], reset, { immediate: true });
// The day's figure for a cell: both shifts together, or the one typed.
const total = (c: SheetCol) => (byShift.value ? shiftTotal(typed(key(c, 'day')), typed(key(c, 'night')), c.kind === 'note') : typed(key(c)));
const changed = computed(() => Object.entries(draft.value).filter(([a, v]) => String(v ?? '').trim() !== stored(a).trim()));
const dirty = computed(() => changed.value.length > 0);

// The sheet with what is typed put in, worked out the way Excel does.
const live = computed(() => {
  const cells: Record<string, Cell> = { ...props.data.cells };
  for (const c of inputs.value) {
    const a = at(c);
    const t = total(c);
    const s = cells[a]?.s;
    const n = Number(t);
    if (!t) cells[a] = s != null ? { s } : {};
    else cells[a] = { ...(t !== '' && Number.isFinite(n) ? { v: n } : { v: t }), ...(s != null ? { s } : {}) };
  }
  const data = { ...props.data, cells };
  return { data, values: evaluate(cells) };
});
const figure = (c: SheetCol) => valueOf(live.value.data, live.value.values, at(c));
const decimals = (v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? 2 : 0);

// ---------- moving between days ----------
const index = computed(() => props.layout.days.findIndex((d) => d.date === date.value));
function go(i: number) {
  const d = props.layout.days[i];
  if (!d || d.date === date.value) return;
  if (dirty.value && !confirm('Discard the changes to this day?')) return;
  date.value = d.date;
}
const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------- saving ----------
const busy = ref(false);
const error = ref<string | null>(null);
const done = ref<string | null>(null);
async function save() {
  busy.value = true;
  error.value = null;
  done.value = null;
  try {
    const changes = changed.value.map(([k, v]) => {
      const [cell, s] = k.split('|');
      return { cell, from: stored(k), to: String(v ?? '').trim(), ...(s ? { shift: s } : {}) };
    });
    await api(`/roastery/roast-sheets/${props.month}`, { method: 'PATCH', body: { changes, cols: props.data.maxCol } });
    done.value = `${label(date.value)} saved`;
    emit('saved');
  } catch (e) {
    error.value = (e as Error).message;
    if ((e as Error).message.includes('reloaded')) emit('saved');
  } finally {
    busy.value = false;
  }
}
defineExpose({ dirty });
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <button class="btn btn-quiet btn-icon btn-sm" :disabled="busy || index <= 0" aria-label="Day before" @click="go(index - 1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <select class="input h-8 w-auto text-[13px]" :disabled="busy" :value="date" aria-label="Day" @change="go(layout.days.findIndex((d) => d.date === ($event.target as HTMLSelectElement).value)); ($event.target as HTMLSelectElement).value = date">
      <option v-for="d in layout.days" :key="d.date" :value="d.date">{{ label(d.date) }}</option>
    </select>
    <button class="btn btn-quiet btn-icon btn-sm" :disabled="busy || index < 0 || index >= layout.days.length - 1" aria-label="Day after" @click="go(index + 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
  </div>

  <p v-if="!day" class="card card-pad text-ink-3">This month's sheet has no row for that day.</p>
  <form v-else @submit.prevent="save">
    <div v-if="worked.length" class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard v-for="c in worked" :key="c.col" :label="c.label" :value="typeof figure(c) === 'number' ? (figure(c) as number) : null" :decimals="decimals(figure(c))" :detail="`For ${label(date)}`" />
    </div>

    <ErrorBox :error="error" />
    <p v-if="done && !dirty" class="notice">{{ done }}</p>

    <fieldset :disabled="busy" class="contents">
    <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <template v-if="byShift">
        <div class="flex rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="Shift">
          <button v-for="s in SHIFTS" :key="s.key" type="button" class="h-8 rounded-lg px-3 text-[13px] transition-colors" :class="shift === s.key ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" :aria-pressed="shift === s.key" @click="shift = s.key">{{ s.label }}</button>
        </div>
        <p class="text-[13px] text-ink-2 tabular-nums">{{ hours }}</p>
      </template>
      <template v-else>
        <button type="button" class="btn btn-quiet btn-sm" :disabled="dirty" @click="splitting = true"><Split :size="16" :stroke-width="1.5" />Enter by shift</button>
        <p class="text-[13px] text-ink-3">These figures are for the whole day. Entering by shift puts them under the day shift</p>
      </template>
    </div>
    <section class="card overflow-hidden">
      <table class="table text-[13px]">
        <thead><tr><th>Blend</th><th class="num w-28 sm:w-40">{{ byShift ? SHIFTS.find((s) => s.key === shift)!.label : 'Batches' }}</th><template v-if="byShift"><th class="num hidden w-28 sm:table-cell">{{ other.label }}</th><th class="num w-16 sm:w-28">Total</th></template></tr></thead>
        <tbody>
          <tr v-for="c in blends" :key="c.col">
            <td :class="Number(total(c)) !== 0 ? 'text-ink' : 'text-ink-2'">{{ c.label }}</td>
            <td class="py-1.5"><input v-model="draft[key(c)]" class="input h-8 text-right tabular-nums" type="number" step="any" inputmode="decimal" :aria-label="`Batches of ${c.label}${byShift ? `, ${shift} shift` : ''}`" /></td>
            <template v-if="byShift">
              <td class="num hidden text-ink-3 sm:table-cell">{{ typed(key(c, other.key)) || '—' }}</td>
              <td class="num font-medium">{{ total(c) || '—' }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-if="others.length || notes.length" class="card card-pad mt-4 grid gap-x-4 sm:grid-cols-[200px_1fr]">
      <div v-for="c in others" :key="c.col" class="field">
        <label class="label" :for="`in-${c.letter}`">{{ c.label }}</label>
        <input :id="`in-${c.letter}`" v-model="draft[key(c)]" class="input tabular-nums" type="number" step="any" inputmode="decimal" />
        <p v-if="byShift && typed(key(c, other.key))" class="hint">{{ other.label }}: {{ typed(key(c, other.key)) }}. Total: {{ total(c) }}</p>
      </div>
      <div v-for="c in notes" :key="c.col" class="field">
        <label class="label" :for="`in-${c.letter}`">{{ c.label }}</label>
        <input :id="`in-${c.letter}`" v-model="draft[key(c)]" class="input" maxlength="500" placeholder="Optional" />
        <p v-if="byShift && typed(key(c, other.key))" class="hint">{{ other.label }}: {{ typed(key(c, other.key)) }}</p>
      </div>
    </section>
    </fieldset>

    <div class="sticky bottom-0 z-10 -mx-1 mt-4 flex items-center justify-end gap-2 bg-page px-1 py-3">
      <span v-if="dirty" class="mr-auto text-[13px] text-ink-2">{{ changed.length }} {{ changed.length === 1 ? 'change' : 'changes' }} not saved</span>
      <button v-if="dirty" type="button" class="btn btn-quiet" :disabled="busy" @click="reset">Undo changes</button>
      <button class="btn" :disabled="busy || !dirty">{{ busy ? 'Saving…' : byShift ? 'Save' : 'Save day' }}</button>
    </div>
  </form>
</template>
