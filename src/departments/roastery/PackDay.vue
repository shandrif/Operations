<script setup lang="ts">
// One day of packing: each line is a product, how many were packed and the roast date the coffee came from.
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmt, fmtDate, todayLocal, weekday } from '@/format';
import { MATURING_DAYS } from '../../../worker/maturing';
import { restDays } from '../../../worker/packaging';
import ErrorBox from '@/components/ErrorBox.vue';
import { shortName, type PackingData, type Product } from './types';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ 'update:date': [string] }>();
const day = computed({ get: () => props.date, set: (v) => v && emit('update:date', v) });

const products = useLoad(() => api<{ products: Product[] }>('/roastery/products'));
const { data, error, reload } = useLoad(() => api<PackingData>(`/roastery/packing?from=${day.value}&to=${day.value}`), [day]);
// The form only shows once the chosen day's data has arrived, so old lines are never saved under a new date.
const loaded = computed(() => data.value?.from ?? null);
const ready = computed(() => !!data.value && loaded.value === day.value && !!products.data.value);

// Number boxes hand back numbers once typed in; norm() compares 8 and "8" as the same.
interface Line { product_id: number | ''; quantity: string | number; roast_date: string; note: string }
const lines = ref<Line[]>([]);
const stamp = ref<string | null>(null);
const original = ref('');
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));
watch(data, (d) => {
  if (!d) return;
  lines.value = d.lines.map((l) => ({ product_id: l.product_id, quantity: String(l.quantity), roast_date: l.roast_date ?? '', note: l.note }));
  stamp.value = d.days[0]?.updated_at ?? null;
  original.value = norm(lines.value);
});
const filled = (l: Line) => l.product_id !== '' || String(l.quantity) !== '' || !!l.roast_date || !!l.note.trim();
const dirty = computed(() => ready.value && norm(lines.value) !== original.value);

const byId = computed(() => new Map((products.data.value?.products ?? []).map((p) => [p.id, p])));
// Products in use, plus any hidden one already on this day.
const choices = computed(() => (products.data.value?.products ?? []).filter((p) => p.active || lines.value.some((l) => l.product_id === p.id)));
const unitOf = (l: Line) => (l.product_id === '' ? '' : byId.value.get(l.product_id)?.unit ?? '');
const kgOf = (l: Line) => {
  const p = l.product_id === '' ? null : byId.value.get(l.product_id);
  const q = Number(l.quantity);
  return p?.kg_per_unit && q ? q * p.kg_per_unit : 0;
};
const totalKg = computed(() => lines.value.reduce((s, l) => s + kgOf(l), 0));
const rest = (l: Line) => (l.roast_date ? restDays(l.roast_date, day.value) : null);

function addLine() {
  const last = lines.value[lines.value.length - 1];
  lines.value.push({ product_id: last?.product_id ?? '', quantity: '', roast_date: last?.roast_date ?? '', note: '' });
}

const busy = ref(false);
const saveError = ref<string | null>(null);
const saved = ref(false);
async function save() {
  const d = loaded.value!;
  const current = lines.value;
  busy.value = true;
  saveError.value = null;
  saved.value = false;
  try {
    const res = await api<{ updated_at: string }>(`/roastery/packing/${d}`, {
      method: 'PUT',
      body: {
        updated_at: stamp.value,
        lines: current.filter(filled).map((l) => ({ product_id: l.product_id, quantity: l.quantity === '' ? null : Number(l.quantity), roast_date: l.roast_date || null, note: l.note })),
      },
    });
    stamp.value = res.updated_at;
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
  if (dirty.value && !confirm('You have unsaved packing on this day. Leave without saving?')) return;
  saved.value = false;
  day.value = d;
}
defineExpose({ dirty, go });
const today = todayLocal();
</script>

<template>
  <ErrorBox :error="error ?? products.error.value" />
  <div class="mb-4 flex flex-wrap items-center gap-2">
    <button class="btn btn-quiet btn-icon" aria-label="Previous day" :disabled="busy" @click="go(addDays(day, -1))"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
    <input :value="day" class="input h-9 w-40" type="date" aria-label="Day" :disabled="busy" @change="go(($event.target as HTMLInputElement).value)" />
    <button class="btn btn-quiet btn-icon" aria-label="Next day" :disabled="busy" @click="go(addDays(day, 1))"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    <p class="ml-1 text-ink-2">{{ weekday(day) }}, {{ fmtDate(day) }}</p>
    <button v-if="day !== today" class="btn btn-quiet btn-sm" :disabled="busy" @click="go(today)">Today</button>
  </div>

  <template v-if="ready">
    <fieldset :disabled="busy" class="m-0 min-w-0 border-0 p-0">
      <section class="card mb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
          <h3 class="text-[15px] font-semibold">Packed</h3>
          <p class="text-[13px] text-ink-2 tabular-nums">{{ lines.filter(filled).length }} lines · {{ fmt(totalKg, 1) }} kg of coffee</p>
        </div>
        <div class="relative overflow-x-auto px-2 pt-2">
          <table class="table min-w-[820px] text-[13px]">
            <thead>
              <tr><th class="w-10 num">#</th><th>Product</th><th class="w-32 num">Quantity</th><th class="w-40">Roast date</th><th>Note</th><th class="w-10"><span class="sr-only">Remove</span></th></tr>
            </thead>
            <tbody>
              <tr v-for="(l, i) in lines" :key="i">
                <td class="num text-ink-3">{{ i + 1 }}</td>
                <td>
                  <select v-model="l.product_id" class="input h-8 min-w-[220px]" :aria-label="`Product, line ${i + 1}`">
                    <option value="" disabled>Choose a product</option>
                    <option v-for="p in choices" :key="p.id" :value="p.id">{{ shortName(p.name) }}</option>
                  </select>
                </td>
                <td>
                  <div class="flex items-center gap-1.5">
                    <input v-model="l.quantity" class="input h-8 min-w-[88px] text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" :aria-label="`Quantity, line ${i + 1}`" />
                    <span class="w-7 text-ink-3">{{ unitOf(l) }}</span>
                  </div>
                </td>
                <td>
                  <input v-model="l.roast_date" class="input h-8" type="date" :max="day" :aria-label="`Roast date, line ${i + 1}`" />
                  <p v-if="rest(l) != null" class="mt-0.5 text-xs" :class="rest(l)! < MATURING_DAYS ? 'text-bad' : 'text-ink-3'">
                    {{ rest(l)! < MATURING_DAYS ? `Rested ${rest(l)} of ${MATURING_DAYS} days` : `Rested ${rest(l)} days` }}
                  </p>
                </td>
                <td><input v-model="l.note" class="input h-8 min-w-[140px]" maxlength="300" :aria-label="`Note, line ${i + 1}`" /></td>
                <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Remove line ${i + 1}`" @click="lines.splice(i, 1)"><Trash2 :size="16" :stroke-width="1.5" /></button></td>
              </tr>
              <tr v-if="!lines.length"><td colspan="6" class="text-ink-3">Nothing packed on this day</td></tr>
            </tbody>
          </table>
        </div>
        <div class="px-5 py-4">
          <button class="btn btn-quiet btn-sm" @click="addLine"><Plus :size="16" :stroke-width="1.5" />Add line</button>
        </div>
      </section>
    </fieldset>
    <p class="mb-2 text-[13px] text-ink-3">Roast date is optional. A lot packed before its {{ MATURING_DAYS }} days are up shows in red.</p>

    <ErrorBox :error="saveError" />
    <div class="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-3 bg-page px-1 py-3">
      <p v-if="saved && !dirty" class="text-[13px] text-good">Saved</p>
      <p v-else-if="dirty" class="text-[13px] text-ink-3">Unsaved changes</p>
      <button class="btn" :disabled="busy || !dirty" @click="save">{{ busy ? 'Saving…' : 'Save day' }}</button>
    </div>
  </template>
</template>
