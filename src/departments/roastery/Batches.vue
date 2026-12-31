<script setup lang="ts">
// Roasting batches, filled in like the PRODUCTION UPDATES workbook: each month keeps its sheet's own formulas, so every
// figure is what Excel would show. Enter a day's batches, or read the month with its totals.
import { computed, onMounted, ref } from 'vue';
import { ChevronLeft, ChevronRight, Plus, Scale } from 'lucide-vue-next';
import { api } from '@/api';
import { auth } from '@/auth';
import { fmtMonth, saudiNow } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { evaluate, type SheetData } from '../../../worker/sheet';
import { batchSizeChanges, batchSizes, dripChanges, readLayout, shiftAt, type BatchSize } from '../../../worker/roast-sheet';
import RoastDayForm from './RoastDayForm.vue';
import RoastMonthView from './RoastMonthView.vue';
import type { RoastSheet, RoastSheetTab } from './types';

// ---------- months ----------
const tabs = ref<RoastSheetTab[]>([]);
const canStart = ref<string | null>(null);
const month = ref<string | null>(null);
const data = ref<SheetData | null>(null);
const loadedFor = ref<string | null>(null);
const pageError = ref<string | null>(null);
const view = ref<'day' | 'month'>('day');
// Today is the day of the shift running now: until 05:00 the night still counts under the date it started.
const today = () => shiftAt(saudiNow()).date;
const date = ref(today());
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
    if (pending.value && auth.user?.sections && !asked) openSetup();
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
  date.value = (days.find((d) => d.date === today()) ?? same ?? days[0])?.date ?? date.value;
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
    const now = today().slice(0, 7);
    const m = tabs.value.find((t) => t.month === now) ?? tabs.value.at(-1);
    if (m) await openMonth(m.month);
  } catch (e) {
    pageError.value = (e as Error).message;
  }
});

// ---------- batch sizes: the kg each batch of a blend counts as ----------
interface SizeForm { letter: string; label: string; green: string | number; roasted: string | number }
const sizes = ref<SizeForm[] | null>(null);
const s = (v: number | null) => (v == null ? '' : String(v));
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
    if (changes.length) await api(`/roastery/roast-sheets/${month.value}`, { method: 'PATCH', body: { changes, cols: data.value!.maxCol } });
    sizes.value = null;
    await loadSheet();
  } catch (e) {
    sizeError.value = (e as Error).message;
    if ((e as Error).message.includes('reloaded')) await loadSheet();
  } finally {
    sizeBusy.value = false;
  }
}

// ---------- new beans: asked once, of the roastery staff, until answered ----------
// A blend with no batch size counts as 0 kg, and the sheet may still need to know if it belongs in the drip totals.
let asked = false;
const unsized = computed(() => (data.value && layout.value ? batchSizes(data.value, layout.value).filter((b) => b.green == null || b.roasted == null) : []));
const dripBlend = computed(() => layout.value?.cols.find((c) => c.letter === data.value?.askDrip) ?? null);
// Only months that were given new beans ask; older sheets have blends that never had a size.
const pending = computed(() => !!month.value && month.value >= '2026-12' && (unsized.value.length > 0 || !!dripBlend.value));
interface Setup { sizes: SizeForm[]; drip: '' | 'yes' | 'no' }
const setup = ref<Setup | null>(null);
const setupError = ref<string | null>(null);
const setupBusy = ref(false);
function openSetup() {
  if (!leaveOk()) return;
  asked = true;
  setupError.value = null;
  setup.value = { sizes: unsized.value.map((b) => ({ ...b, green: s(b.green), roasted: s(b.roasted) })), drip: '' };
}
async function saveSetup() {
  setupBusy.value = true;
  setupError.value = null;
  try {
    const f = setup.value!;
    const d = data.value!;
    const L = layout.value!;
    const typed = new Map(f.sizes.map((z) => [z.letter, z]));
    const list = batchSizes(d, L).map((b) => ({ letter: b.letter, green: Number(typed.get(b.letter)?.green ?? b.green), roasted: Number(typed.get(b.letter)?.roasted ?? b.roasted) }));
    const changes = [...(f.sizes.length ? batchSizeChanges(d, L, list) : []), ...(f.drip === 'yes' ? dripChanges(d, L, dripBlend.value!.letter) : [])];
    await api(`/roastery/roast-sheets/${month.value}`, { method: 'PATCH', body: { changes, cols: d.maxCol, ...(f.drip ? { drip_answered: true } : {}) } });
    setup.value = null;
    await loadSheet();
  } catch (e) {
    setupError.value = (e as Error).message;
    if ((e as Error).message.includes('reloaded')) await loadSheet();
  } finally {
    setupBusy.value = false;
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
    </div>
  </div>

  <ErrorBox :error="pageError" />
  <p v-if="!data && !pageError" class="text-ink-3">Loading…</p>
  <p v-else-if="data && !layout" class="card card-pad text-ink-3">This month's sheet has no dates.</p>
  <template v-else-if="data && layout && loadedFor === month">
    <div v-if="pending" class="notice mb-4 flex flex-wrap items-center justify-between gap-3">
      <p>{{ unsized.length ? `New beans need a batch size. Their batches count as 0 kg until it is set: ${unsized.map((b) => b.label).join(', ')}` : `Does ${dripBlend!.label} count in the drip totals?` }}</p>
      <button type="button" class="btn btn-quiet btn-sm" @click="openSetup">{{ unsized.length ? 'Set batch sizes' : 'Answer' }}</button>
    </div>
    <RoastDayForm v-if="view === 'day'" ref="dayForm" v-model:date="date" :month="month!" :data="data" :layout="layout" @saved="loadSheet" />
    <RoastMonthView v-else :data="data" :layout="layout" :values="values" @open-day="openDay" />
  </template>

  <Modal v-if="setup" title="New beans" wide @close="setup = null">
    <form @submit.prevent="saveSetup">
      <ErrorBox :error="setupError" />
      <template v-if="setup.sizes.length">
        <p class="mb-4 text-[13px] text-ink-2">How many kg is one batch? Enter the green coffee going in and the roasted coffee coming out. You are asked once, and can correct it later under Batch sizes.</p>
        <div class="mb-6 overflow-x-auto">
          <table class="table text-[13px]">
            <thead><tr><th>Bean</th><th class="w-24 num sm:w-32">Green kg</th><th class="w-24 num sm:w-32">Roasted kg</th></tr></thead>
            <tbody>
              <tr v-for="z in setup.sizes" :key="z.letter">
                <td>{{ z.label }}</td>
                <td class="py-1.5"><input v-model="z.green" class="input h-8 text-right tabular-nums" type="number" min="0.1" step="any" inputmode="decimal" required :aria-label="`Green kg per batch of ${z.label}`" /></td>
                <td class="py-1.5"><input v-model="z.roasted" class="input h-8 text-right tabular-nums" type="number" min="0.1" step="any" inputmode="decimal" required :aria-label="`Roasted kg per batch of ${z.label}`" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <fieldset v-if="dripBlend">
        <legend class="mb-1 text-sm font-medium">Does {{ dripBlend.label }} count in the drip totals?</legend>
        <p class="mb-3 text-[13px] text-ink-2">These are Total roasted drip and Total Brazil consumption in the month. The day and month totals count it either way.</p>
        <label class="mb-2 flex items-center gap-2 text-sm"><input v-model="setup.drip" type="radio" value="yes" required class="h-4 w-4 accent-ink" />Yes, count it in both</label>
        <label class="flex items-center gap-2 text-sm"><input v-model="setup.drip" type="radio" value="no" required class="h-4 w-4 accent-ink" />No, leave it out</label>
      </fieldset>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="setup = null">Later</button>
        <button class="btn" :disabled="setupBusy">{{ setupBusy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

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
      <div class="sticky -bottom-5 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="sizes = null">Cancel</button>
        <button class="btn" :disabled="sizeBusy">{{ sizeBusy ? 'Saving…' : 'Save batch sizes' }}</button>
      </div>
    </form>
  </Modal>

</template>
