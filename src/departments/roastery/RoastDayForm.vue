<script setup lang="ts">
// One day of the month's sheet as a form: batches of each blend, REJECTION and NOTE. IN KG ROASTED and GREEN are the
// sheet's own formulas for that row, worked out as you type.
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import ErrorBox from '@/components/ErrorBox.vue';
import StatCard from '@/components/StatCard.vue';
import { addr, cellInput, evaluate, type Cell, type SheetData } from '../../../worker/sheet';
import { valueOf, type Layout, type SheetCol } from '../../../worker/roast-sheet';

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

// What is typed, by cell, as text (number boxes hand back numbers; they are compared as text).
const draft = ref<Record<string, string>>({});
const stored = (a: string) => cellInput(props.data.cells[a]);
function reset() {
  draft.value = day.value ? Object.fromEntries(inputs.value.map((c) => [at(c), stored(at(c))])) : {};
}
watch([() => props.data, day], reset, { immediate: true });
const changed = computed(() => Object.entries(draft.value).filter(([a, v]) => String(v ?? '').trim() !== stored(a).trim()));
const dirty = computed(() => changed.value.length > 0);

// The sheet with what is typed put in, worked out the way Excel does.
const live = computed(() => {
  const cells: Record<string, Cell> = { ...props.data.cells };
  for (const [a, v] of Object.entries(draft.value)) {
    const t = String(v ?? '').trim();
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
    const changes = changed.value.map(([cell, v]) => ({ cell, from: stored(cell), to: String(v ?? '').trim() }));
    await api(`/roastery/roast-sheets/${props.month}`, { method: 'PATCH', body: { changes } });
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
    <section class="card overflow-hidden">
      <table class="table text-[13px]">
        <thead><tr><th>Blend</th><th class="num w-40">Batches</th></tr></thead>
        <tbody>
          <tr v-for="c in blends" :key="c.col">
            <td :class="draft[at(c)] !== '' && Number(draft[at(c)]) !== 0 ? 'text-ink' : 'text-ink-2'">{{ c.label }}</td>
            <td class="py-1.5"><input v-model="draft[at(c)]" class="input h-8 text-right tabular-nums" type="number" step="any" inputmode="decimal" :aria-label="`Batches of ${c.label}`" /></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-if="others.length || notes.length" class="card card-pad mt-4 grid gap-x-4 sm:grid-cols-[200px_1fr]">
      <div v-for="c in others" :key="c.col" class="field">
        <label class="label" :for="`in-${c.letter}`">{{ c.label }}</label>
        <input :id="`in-${c.letter}`" v-model="draft[at(c)]" class="input tabular-nums" type="number" step="any" inputmode="decimal" />
      </div>
      <div v-for="c in notes" :key="c.col" class="field">
        <label class="label" :for="`in-${c.letter}`">{{ c.label }}</label>
        <input :id="`in-${c.letter}`" v-model="draft[at(c)]" class="input" maxlength="500" placeholder="Optional" />
      </div>
    </section>
    </fieldset>

    <div class="sticky bottom-0 z-10 -mx-1 mt-4 flex items-center justify-end gap-2 bg-page px-1 py-3">
      <span v-if="dirty" class="mr-auto text-[13px] text-ink-2">{{ changed.length }} {{ changed.length === 1 ? 'change' : 'changes' }} not saved</span>
      <button v-if="dirty" type="button" class="btn btn-quiet" :disabled="busy" @click="reset">Undo changes</button>
      <button class="btn" :disabled="busy || !dirty">{{ busy ? 'Saving…' : 'Save day' }}</button>
    </div>
  </form>
</template>
