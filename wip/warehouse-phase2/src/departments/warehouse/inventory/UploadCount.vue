<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, FileUp } from 'lucide-vue-next';
import { api } from '@/api';
import { fmt, fmtMonth, shiftMonth, todayLocal } from '@/format';
import Modal from '@/components/Modal.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import { downloadTemplate, readCountFile } from './sheet';
import { countTotals, pct, type CountData, type CountItem } from './types';

// Upload a month's count from an Excel file in the 'Inventory Count ' layout. The file is read here in the browser,
// checked and previewed; nothing is saved until Save. Saving replaces the whole month.
const props = defineProps<{ data: CountData }>();
const emit = defineEmits<{ close: []; saved: [month: string] }>();

const thisMonth = todayLocal().slice(0, 7);
const month = ref(props.data.latest ? (shiftMonth(props.data.latest, 1) > thisMonth ? thisMonth : shiftMonth(props.data.latest, 1)) : thisMonth);
const replaces = computed(() => props.data.months.includes(month.value));

const fileName = ref('');
const reading = ref(false);
const parsed = ref<{ items: CountItem[]; errors: string[]; sheet: string } | null>(null);
const error = ref<string | null>(null);

async function pick(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  fileName.value = file.name;
  error.value = null;
  parsed.value = null;
  reading.value = true;
  try {
    parsed.value = await readCountFile(file, props.data.locations);
  } catch (err) {
    error.value = `This file could not be read: ${(err as Error).message}`;
  } finally {
    reading.value = false;
  }
}

const totals = computed(() => (parsed.value ? countTotals(parsed.value.items, props.data.locations.length) : null));
// Compared with the count on screen, so the manager sees what changes.
const known = computed(() => new Set(props.data.items.map((i) => i.code)));
const newCodes = computed(() => parsed.value?.items.filter((i) => !known.value.has(i.code)).length ?? 0);
const missing = computed(() => {
  const inFile = new Set(parsed.value?.items.map((i) => i.code) ?? []);
  return props.data.items.filter((i) => !inFile.has(i.code)).length;
});
const zeroCost = computed(() => parsed.value?.items.filter((i) => i.avg_cost === 0 && i.qty.some((q) => q > 0)).length ?? 0);
const canSave = computed(() => !!parsed.value && parsed.value.items.length > 0 && parsed.value.errors.length === 0 && /^\d{4}-\d{2}$/.test(month.value));

const saving = ref(false);
async function save() {
  if (!canSave.value) return;
  if (replaces.value && !confirm(`Replace the saved ${fmtMonth(month.value)} count with this file?`)) return;
  saving.value = true;
  error.value = null;
  try {
    await api(`/warehouse/inventory/count/${month.value}`, { method: 'POST', body: { items: parsed.value!.items } });
    emit('saved', month.value);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

const templating = ref(false);
async function template() {
  templating.value = true;
  try {
    await downloadTemplate(month.value, props.data);
  } finally {
    templating.value = false;
  }
}
</script>

<template>
  <Modal title="Upload count" wide @close="emit('close')">
    <ErrorBox :error="error" />
    <div class="flex flex-wrap items-end gap-3">
      <div>
        <label class="label mb-1.5 block" for="inv-month">Count month</label>
        <input id="inv-month" v-model="month" type="month" class="input h-9 w-44 text-sm" :max="thisMonth" />
      </div>
      <label class="btn btn-sm cursor-pointer">
        <FileUp :size="16" :stroke-width="1.5" />Choose file
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="sr-only" @change="pick" />
      </label>
      <button class="btn btn-quiet btn-sm" :disabled="templating" @click="template"><Download :size="16" :stroke-width="1.5" />Download template</button>
    </div>
    <p class="hint mt-2">
      Same layout as the Inventory Count sheet: code in A, name in B, unit in C, average cost in D, and quantities in
      {{ data.locations.map((l, k) => `${'EGIKMOQSU'[k]} (${l.name})`).join(', ') }}, items from the row under the "New SKU" header.
      The template lists the items and costs of the count on screen with blank quantities.
    </p>
    <p v-if="replaces" class="notice mt-3 mb-0">A count is already saved for {{ fmtMonth(month) }}. Saving replaces all of it.</p>

    <p v-if="reading" class="mt-5 text-ink-2">Reading {{ fileName }}…</p>
    <template v-if="parsed && totals">
      <div class="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
        <div>
          <p class="text-[13px] text-ink-2">{{ fileName }}<template v-if="parsed.sheet"> · sheet {{ parsed.sheet }}</template></p>
          <p class="mt-1 text-[28px] leading-none font-medium tabular-nums">{{ fmt(totals.total, 2) }} <span class="text-base text-ink-2">SAR</span></p>
          <p class="mt-1 text-[13px] text-ink-3">{{ fmt(parsed.items.length) }} items read</p>
        </div>
        <ul class="text-right text-[13px] text-ink-2">
          <li v-if="newCodes">{{ newCodes }} item{{ newCodes === 1 ? '' : 's' }} not in the count on screen</li>
          <li v-if="missing">{{ missing }} item{{ missing === 1 ? '' : 's' }} of the count on screen not in the file</li>
          <li v-if="zeroCost">{{ zeroCost }} item{{ zeroCost === 1 ? '' : 's' }} in stock with average cost 0</li>
        </ul>
      </div>
      <table class="table mt-3">
        <thead><tr><th>Location</th><th class="text-right">Qty</th><th class="text-right">Value (SAR)</th><th class="text-right">Share</th></tr></thead>
        <tbody>
          <tr v-for="(l, k) in data.locations" :key="l.id">
            <td>{{ l.name }}</td>
            <td class="num">{{ fmt(totals.total_qty[k]) }}</td>
            <td class="num">{{ fmt(totals.location_values[k], 2) }}</td>
            <td class="num">{{ pct(totals.shares[k]) }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="parsed.errors.length" class="error mt-4" role="alert">
        <p class="font-medium">{{ parsed.errors.length }} row{{ parsed.errors.length === 1 ? '' : 's' }} to fix in the file before it can be saved</p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="e in parsed.errors.slice(0, 20)" :key="e">{{ e }}</li>
          <li v-if="parsed.errors.length > 20">and {{ parsed.errors.length - 20 }} more</li>
        </ul>
      </div>
    </template>

    <div class="mt-5 flex justify-end gap-2">
      <button class="btn btn-quiet" @click="emit('close')">Cancel</button>
      <button class="btn" :disabled="!canSave || saving" @click="save">{{ saving ? 'Saving…' : `Save ${fmtMonth(month)}` }}</button>
    </div>
  </Modal>
</template>
