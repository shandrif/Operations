<script setup lang="ts">
// Green bean samples: each sample a supplier sends, its cupping score and whether it was approved.
// Added by hand, or uploaded from the team's sample report sheet (.ods or .xlsx).
import { computed, nextTick, ref } from 'vue';
import { Pencil, Plus, Search, Upload } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, todayLocal } from '@/format';
import { readSheetFile } from '@/sheetFile';
import { readSheet, uploadNew, type ReadSample } from '../../../worker/samples';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import { RESULT_LABEL, type GreenSample } from './types';

const { data, error, reload } = useLoad(() => api<{ samples: GreenSample[] }>('/roastery/samples'));
const samples = computed(() => data.value?.samples ?? []);

// ---------- figures ----------
const approved = computed(() => samples.value.filter((s) => s.result === 'approved').length);
const decided = computed(() => samples.value.filter((s) => s.result !== 'pending').length);
const pending = computed(() => samples.value.length - decided.value);
const noScore = computed(() => samples.value.filter((s) => s.cupping_score == null).length);

// ---------- filters ----------
type Filter = 'all' | 'pending' | 'approved' | 'not_approved' | 'no_score';
const filter = ref<Filter>('all');
const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'not_approved', label: 'Not approved' },
  { key: 'no_score', label: 'No score' },
];
const q = ref('');
const shown = computed(() => {
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  return samples.value.filter((s) => {
    if (filter.value === 'no_score' ? s.cupping_score != null : filter.value !== 'all' && s.result !== filter.value) return false;
    const hay = `${s.origin} ${s.supplier} ${s.lot} ${s.process} ${s.grade} ${s.note}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
});
const score = (v: number) => fmt(v, v % 1 ? 2 : 0).replace(/(\.\d)0$/, '$1');
const badge = (r: GreenSample['result']) => (r === 'approved' ? 'badge badge-good' : r === 'not_approved' ? 'badge badge-bad' : 'badge');

const busy = ref(false);
const formError = ref<string | null>(null);

// ---------- add or edit one sample, in its own row ----------
// One row is open at a time. id 0 is a new sample, shown at the top of the table.
interface Form { id: number; origin: string; supplier: string; lot: string; process: string; grade: string; received_date: string; bean_status: string; result: GreenSample['result']; cupping_score: string | number; qty_g: string | number; note: string; max: string }
const form = ref<Form | null>(null);
const rowError = ref<string | null>(null);
let opened = '';
const changed = () => !!form.value && JSON.stringify(form.value) !== opened;
function openSample(s?: GreenSample, focus = 'eo') {
  if (busy.value) return;
  if (form.value && form.value.id === (s?.id ?? 0)) return;
  if (changed() && !confirm('Discard the changes to the sample you are editing?')) return;
  rowError.value = null;
  done.value = null;
  const max = todayLocal();
  form.value = s
    ? { id: s.id, origin: s.origin, supplier: s.supplier, lot: s.lot, process: s.process, grade: s.grade, received_date: s.received_date ?? '', bean_status: s.bean_status, result: s.result, cupping_score: s.cupping_score ?? '', qty_g: s.qty_g ?? '', note: s.note, max }
    : { id: 0, origin: '', supplier: '', lot: '', process: '', grade: '', received_date: max, bean_status: '', result: 'pending', cupping_score: '', qty_g: '', note: '', max };
  opened = JSON.stringify(form.value);
  nextTick(() => document.getElementById(focus)?.focus());
}
function cancelSample() {
  if (busy.value) return;
  if (changed() && !confirm('Discard your changes?')) return;
  form.value = null;
  rowError.value = null;
}
async function saveSample() {
  const f = form.value!;
  if (!f.origin.trim()) {
    rowError.value = 'Fill in the origin and name.';
    document.getElementById('eo')?.focus();
    return;
  }
  // A number box holding something it cannot read (like "8e") reads as empty; stop rather than clear the stored value.
  for (const id of ['ed', 'eq', 'esc']) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && !el.checkValidity()) {
      rowError.value = el.validationMessage || 'Check this value.';
      el.focus();
      return;
    }
  }
  busy.value = true;
  rowError.value = null;
  try {
    const body = { origin: f.origin, supplier: f.supplier, lot: f.lot, process: f.process, grade: f.grade, received_date: f.received_date || null, bean_status: f.bean_status, result: f.result, cupping_score: f.cupping_score === '' ? null : Number(f.cupping_score), qty_g: f.qty_g === '' ? null : Number(f.qty_g), note: f.note };
    if (f.id) await api(`/roastery/samples/${f.id}`, { method: 'PATCH', body });
    else await api('/roastery/samples', { body });
    form.value = null;
    await reload();
  } catch (e) {
    rowError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') cancelSample();
  else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && !busy.value) {
    e.preventDefault();
    saveSample();
  }
}
async function removeSample() {
  const f = form.value!;
  if (!confirm(`Delete the sample ${f.origin}?`)) return;
  busy.value = true;
  rowError.value = null;
  try {
    await api(`/roastery/samples/${f.id}`, { method: 'DELETE' });
    form.value = null;
    await reload();
  } catch (e) {
    rowError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- upload the sample report sheet ----------
const upload = ref<{ file: string; rows: (ReadSample & { duplicate: boolean })[]; missing: string[] } | null>(null);
const uploadOpen = ref(false);
const done = ref<string | null>(null);
function openUpload() {
  formError.value = null;
  upload.value = null;
  uploadOpen.value = true;
}
async function pickFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  formError.value = null;
  upload.value = null;
  busy.value = true;
  try {
    const { samples: read, missing } = readSheet(await readSheetFile(file), todayLocal());
    const { isNew } = uploadNew(read, samples.value);
    upload.value = { file: file.name, rows: read.map((s, i) => ({ ...s, duplicate: !isNew[i] })), missing };
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const toAdd = computed(() => upload.value?.rows.filter((r) => !r.duplicate) ?? []);
const withIssues = computed(() => toAdd.value.filter((r) => r.issues.length));
async function importRows() {
  busy.value = true;
  formError.value = null;
  try {
    // The whole sheet goes to the server, which skips rows uploaded before in the same way as the preview.
    const rows = upload.value!.rows.map(({ issues: _i, duplicate: _d, ...s }) => s);
    const res = await api<{ added: number; skipped: number }>('/roastery/samples/import', { body: { file: upload.value!.file, rows } });
    uploadOpen.value = false;
    done.value = `Added ${fmt(res.added)} ${res.added === 1 ? 'sample' : 'samples'}${res.skipped ? `. ${fmt(res.skipped)} were already here` : ''}`;
    await reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ErrorBox :error="error" />
  <p v-if="done" class="notice">{{ done }}</p>

  <template v-if="data">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Samples" :value="samples.length" :detail="samples.length ? `Last received ${fmtDate(samples.find((s) => s.received_date)?.received_date)}` : 'None yet'" />
      <StatCard label="Approved" :value="approved" :detail="decided ? `${fmt((approved / decided) * 100)}% of ${fmt(decided)} decided` : 'None decided yet'" />
      <StatCard label="Pending" :value="pending" detail="Waiting for a result" />
      <StatCard label="No cupping score" :value="noScore" :detail="noScore ? 'Add a score to each sample' : 'Every sample is scored'" :tone="noScore ? 'bad' : 'good'" />
    </div>

    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative">
          <span class="sr-only">Search samples</span>
          <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input v-model="q" class="input h-9 w-56 pl-9" placeholder="Search" />
        </label>
        <div class="no-scrollbar flex max-w-full overflow-x-auto rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="Show">
          <button v-for="f in filters" :key="f.key" class="h-8 shrink-0 rounded-lg px-3 text-[13px] transition-colors" :class="filter === f.key ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="filter = f.key">{{ f.label }}</button>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-quiet" @click="openUpload"><Upload :size="16" :stroke-width="1.5" />Upload sheet</button>
        <button class="btn" @click="openSample()"><Plus :size="16" :stroke-width="1.5" />Add sample</button>
      </div>
    </div>

    <section class="card relative overflow-x-auto">
      <table class="table min-w-[960px] text-[13px]">
        <thead>
          <tr><th>Received</th><th>Sample</th><th>Supplier</th><th>Process</th><th>Grade</th><th class="num">Qty</th><th class="num">Cupping score</th><th>Result</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
        </thead>
        <tbody>
          <template v-if="form && form.id === 0">
          <tr class="bg-raised/60 align-top [&>td]:h-auto [&>td]:py-2 [&>td]:align-top" @keydown="onKey">
            <td><input id="ed" v-model="form.received_date" class="input h-8 w-[128px] px-2 text-[13px]" type="date" :max="form.max" aria-label="Received" /></td>
            <td class="min-w-[200px] space-y-1.5">
              <input id="eo" v-model="form.origin" class="input h-8 px-2 text-[13px]" maxlength="120" placeholder="Origin and name" aria-label="Origin and name" />
              <div class="flex gap-1.5">
                <input v-model="form.lot" class="input h-8 px-2 text-[13px]" maxlength="80" placeholder="Lot" aria-label="Lot" />
                <input v-model="form.bean_status" class="input h-8 px-2 text-[13px]" maxlength="40" placeholder="Bean status" aria-label="Bean status" />
              </div>
              <input v-model="form.note" class="input h-8 px-2 text-[13px]" maxlength="500" placeholder="Note" aria-label="Note" />
            </td>
            <td><input v-model="form.supplier" class="input h-8 min-w-[80px] px-2 text-[13px]" maxlength="80" aria-label="Supplier" /></td>
            <td><input v-model="form.process" class="input h-8 min-w-[80px] px-2 text-[13px]" maxlength="80" placeholder="Natural…" aria-label="Process" /></td>
            <td><input v-model="form.grade" class="input h-8 w-16 px-2 text-[13px]" maxlength="40" placeholder="G1" aria-label="Grade" /></td>
            <td><input id="eq" v-model="form.qty_g" class="input h-8 w-[72px] px-2 text-right text-[13px] tabular-nums" type="number" min="0" max="1000" step="any" inputmode="decimal" placeholder="g" aria-label="Qty in grams, 0 to 1,000" /></td>
            <td><input id="esc" v-model="form.cupping_score" class="input h-8 w-[72px] px-2 text-right text-[13px] tabular-nums" type="number" min="0" max="100" step="any" inputmode="decimal" placeholder="/100" aria-label="Cupping score out of 100" /></td>
            <td>
              <select v-model="form.result" class="input h-8 w-[116px] px-2 text-[13px]" aria-label="Result">
                <option v-for="(label, key) in RESULT_LABEL" :key="key" :value="key">{{ label }}</option>
              </select>
            </td>
            <td />
          </tr>
          <tr class="bg-raised/60" @keydown="onKey">
            <td colspan="9" class="h-auto pt-0 pb-3">
              <div class="flex flex-wrap items-center gap-2">
                <button class="btn btn-sm" :disabled="busy" @click="saveSample">{{ busy ? 'Saving…' : 'Save' }}</button>
                <button class="btn btn-quiet btn-sm" :disabled="busy" @click="cancelSample">Cancel</button>
                <button v-if="form.id" class="btn btn-quiet btn-sm border-0 text-bad" :disabled="busy" @click="removeSample">Delete</button>
                <p v-if="rowError" class="ml-2 text-bad" role="alert">{{ rowError }}</p>
              </div>
            </td>
          </tr>
          </template>
          <template v-for="s in shown" :key="s.id">
          <template v-if="form && form.id === s.id">
          <tr class="bg-raised/60 align-top [&>td]:h-auto [&>td]:py-2 [&>td]:align-top" @keydown="onKey">
            <td><input id="ed" v-model="form.received_date" class="input h-8 w-[128px] px-2 text-[13px]" type="date" :max="form.max" aria-label="Received" /></td>
            <td class="min-w-[200px] space-y-1.5">
              <input id="eo" v-model="form.origin" class="input h-8 px-2 text-[13px]" maxlength="120" placeholder="Origin and name" aria-label="Origin and name" />
              <div class="flex gap-1.5">
                <input v-model="form.lot" class="input h-8 px-2 text-[13px]" maxlength="80" placeholder="Lot" aria-label="Lot" />
                <input v-model="form.bean_status" class="input h-8 px-2 text-[13px]" maxlength="40" placeholder="Bean status" aria-label="Bean status" />
              </div>
              <input v-model="form.note" class="input h-8 px-2 text-[13px]" maxlength="500" placeholder="Note" aria-label="Note" />
            </td>
            <td><input v-model="form.supplier" class="input h-8 min-w-[80px] px-2 text-[13px]" maxlength="80" aria-label="Supplier" /></td>
            <td><input v-model="form.process" class="input h-8 min-w-[80px] px-2 text-[13px]" maxlength="80" placeholder="Natural…" aria-label="Process" /></td>
            <td><input v-model="form.grade" class="input h-8 w-16 px-2 text-[13px]" maxlength="40" placeholder="G1" aria-label="Grade" /></td>
            <td><input id="eq" v-model="form.qty_g" class="input h-8 w-[72px] px-2 text-right text-[13px] tabular-nums" type="number" min="0" max="1000" step="any" inputmode="decimal" placeholder="g" aria-label="Qty in grams, 0 to 1,000" /></td>
            <td><input id="esc" v-model="form.cupping_score" class="input h-8 w-[72px] px-2 text-right text-[13px] tabular-nums" type="number" min="0" max="100" step="any" inputmode="decimal" placeholder="/100" aria-label="Cupping score out of 100" /></td>
            <td>
              <select v-model="form.result" class="input h-8 w-[116px] px-2 text-[13px]" aria-label="Result">
                <option v-for="(label, key) in RESULT_LABEL" :key="key" :value="key">{{ label }}</option>
              </select>
            </td>
            <td />
          </tr>
          <tr class="bg-raised/60" @keydown="onKey">
            <td colspan="9" class="h-auto pt-0 pb-3">
              <div class="flex flex-wrap items-center gap-2">
                <button class="btn btn-sm" :disabled="busy" @click="saveSample">{{ busy ? 'Saving…' : 'Save' }}</button>
                <button class="btn btn-quiet btn-sm" :disabled="busy" @click="cancelSample">Cancel</button>
                <button v-if="form.id" class="btn btn-quiet btn-sm border-0 text-bad" :disabled="busy" @click="removeSample">Delete</button>
                <p v-if="rowError" class="ml-2 text-bad" role="alert">{{ rowError }}</p>
              </div>
            </td>
          </tr>
          </template>
          <tr v-else>
            <td class="whitespace-nowrap text-ink-2">{{ s.received_date ? fmtDate(s.received_date) : '—' }}</td>
            <td class="whitespace-normal">
              <span class="text-sm">{{ s.origin }}</span>
              <p v-if="s.lot" class="text-ink-3">Lot {{ s.lot }}</p>
              <p v-if="s.note" class="max-w-xs text-ink-3">{{ s.note }}</p>
            </td>
            <td>{{ s.supplier }}</td>
            <td>{{ s.process }}</td>
            <td>{{ s.grade }}</td>
            <td class="num text-ink-2">{{ s.qty_g != null ? `${fmt(s.qty_g, s.qty_g % 1 ? 1 : 0)} g` : '—' }}</td>
            <td class="num">
              <span v-if="s.cupping_score != null" class="text-sm font-medium">{{ score(s.cupping_score) }}</span>
              <button v-else class="btn btn-quiet btn-sm" @click="openSample(s, 'esc')">Add score</button>
            </td>
            <td><span :class="badge(s.result)">{{ RESULT_LABEL[s.result] }}</span></td>
            <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit ${s.origin}`" @click="openSample(s)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          </template>
          <tr v-if="!shown.length && !(form && !form.id)">
            <td colspan="9" class="text-ink-3">{{ samples.length ? 'No samples match' : 'No samples yet. Add one, or upload the sample report sheet.' }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </template>

  <Modal v-if="uploadOpen" title="Upload sample report" wide @close="uploadOpen = false">
    <ErrorBox :error="formError" />
    <p class="mb-4 text-[13px] text-ink-2">Choose the sample report sheet (.ods or .xlsx). You will see what was found before anything is added. Samples already here are skipped.</p>
    <label class="btn btn-quiet mb-4 cursor-pointer">
      <Upload :size="16" :stroke-width="1.5" />{{ upload ? 'Choose another file' : 'Choose file' }}
      <input type="file" accept=".ods,.xlsx" class="sr-only" :disabled="busy" @change="pickFile" />
    </label>
    <p v-if="busy && !upload" class="text-[13px] text-ink-2">Reading…</p>

    <template v-if="upload">
      <p v-if="upload.missing.length" class="error">Could not find a column named {{ upload.missing.join(', ') }} in {{ upload.file }}.</p>
      <template v-else>
        <p class="mb-1 text-sm">
          <span class="font-medium">{{ upload.file }}:</span> {{ fmt(upload.rows.length) }} samples found, {{ fmt(toAdd.length) }} new<template v-if="upload.rows.length - toAdd.length">, {{ fmt(upload.rows.length - toAdd.length) }} already here</template>
        </p>
        <p v-if="withIssues.length" class="mb-3 text-[13px] text-bad">{{ withIssues.length }} {{ withIssues.length === 1 ? 'has a value' : 'have a value' }} that could not be read. It is left empty and the sheet's text is kept in the note, so it can be fixed after.</p>
        <div class="relative max-h-[50vh] overflow-auto rounded-lg border border-line">
          <table class="table min-w-[720px] text-[13px]">
            <thead><tr><th>Received</th><th>Sample</th><th>Supplier</th><th>Process</th><th>Result</th><th /></tr></thead>
            <tbody>
              <tr v-for="(r, i) in upload.rows" :key="i" :class="r.duplicate ? 'text-ink-3' : ''">
                <td class="whitespace-nowrap">{{ r.received_date ? fmtDate(r.received_date) : '—' }}</td>
                <td class="whitespace-normal">{{ r.origin }}<p v-if="r.lot" class="text-ink-3">Lot {{ r.lot }}</p><p v-for="x in r.issues" :key="x" class="text-bad">{{ x }}</p></td>
                <td>{{ r.supplier }}</td>
                <td>{{ r.process }}</td>
                <td>{{ RESULT_LABEL[r.result] }}</td>
                <td class="whitespace-nowrap">{{ r.duplicate ? 'Already here' : '' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="btn btn-quiet" @click="uploadOpen = false">Cancel</button>
      <button class="btn" :disabled="busy || !toAdd.length" @click="importRows">{{ busy && upload ? 'Adding…' : toAdd.length ? `Add ${fmt(toAdd.length)} ${toAdd.length === 1 ? 'sample' : 'samples'}` : 'Nothing new to add' }}</button>
    </div>
  </Modal>
</template>
