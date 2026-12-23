<script setup lang="ts">
// The weekly upload: one or both Oracle exports at once. Each file is read and checked here first. Before saving, the
// team says whether they met any suppliers (once a week), and the reports and meetings are saved together.
import { computed, ref } from 'vue';
import { FileUp, Plus, Trash2, X } from 'lucide-vue-next';
import { api, fmtDateTime } from '@/api';
import { fmt, fmtDate, todayLocal } from '@/format';
import { readSheetFile } from '@/sheetFile';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { parseReport, reportDate, REPORT_NAME, type ReportKind } from '../../../worker/procurement-calc';
import type { MeetingInput } from '../../../worker/meetings';
import { weekStart } from '../../../worker/roastery-calc';
import MeetingFields from './MeetingFields.vue';
import { useLeaveGuard } from './useLeaveGuard';
import { blankMeeting, type ProcurementData, type Upload } from './types';

const props = defineProps<{ data: ProcurementData }>();
const emit = defineEmits<{ changed: [] }>();

interface Picked { name: string; cells: string[][]; kind: ReportKind; lines: number; date: string }
const picked = ref<Picked[]>([]);
const errors = ref<string[]>([]);
const done = ref<string | null>(null);
const busy = ref(false);
const over = ref(false);
const MAX_ROWS = 5000; // readSheetFile stops there

async function pick(files: FileList | null | undefined) {
  over.value = false;
  if (!files?.length || busy.value) return;
  errors.value = [];
  saveError.value = null;
  done.value = null;
  busy.value = true;
  for (const f of Array.from(files)) {
    try {
      if (!f.name.toLowerCase().endsWith('.xlsx')) throw new Error('Choose the .xlsx file exported from Oracle.');
      const cells = await readSheetFile(f);
      if (cells.length >= MAX_ROWS) throw new Error(`The file has more than ${fmt(MAX_ROWS)} rows, which is more than the app can read.`);
      const { kind, rows } = parseReport(cells);
      // Picking a second file of the same kind replaces the first
      picked.value = [...picked.value.filter((p) => p.kind !== kind), { name: f.name, cells, kind, lines: rows.length, date: reportDate(f.name) ?? '' }];
    } catch (e) {
      errors.value.push(`${f.name}: ${(e as Error).message}`);
    }
  }
  busy.value = false;
}
function choose(e: Event) {
  const input = e.target as HTMLInputElement;
  pick(input.files).finally(() => (input.value = ''));
}
const existing = (p: Picked) => props.data.uploads.find((u) => u.kind === p.kind && u.report_date === p.date);

// ---------- supplier meetings ----------
const met = ref<boolean | null>(null);
const meetings = ref<{ key: number; form: MeetingInput }[]>([]);
let nextKey = 0;
const addMeeting = () => meetings.value.push({ key: nextKey++, form: blankMeeting() });
function answer(yes: boolean) {
  met.value = yes;
  if (yes && !meetings.value.length) addMeeting();
}
// The answer already given for this week, by the newest report date picked: then the question is not asked again.
const answered = computed(() => {
  const date = picked.value.map((p) => p.date).sort().at(-1);
  return date ? props.data.answers.find((a) => a.week_start === weekStart(date)) : undefined;
});
useLeaveGuard(() => picked.value.length > 0 && met.value === true && meetings.value.some((m) => m.form.supplier || m.form.notes.content?.length));

const saveError = ref<string | null>(null);
async function save() {
  busy.value = true;
  errors.value = [];
  saveError.value = null;
  const n = met.value ? meetings.value.length : 0;
  const saved = [...picked.value.map((p) => `${REPORT_NAME[p.kind]} of ${fmtDate(p.date)}`), ...(n ? [`${n} supplier ${n === 1 ? 'meeting' : 'meetings'}`] : [])];
  try {
    await api('/procurement/uploads', {
      body: {
        reports: picked.value.map((p) => ({ file_name: p.name, report_date: p.date, cells: p.cells })),
        ...(met.value == null ? {} : { had_meetings: met.value }),
        meetings: met.value ? meetings.value.map((m) => m.form) : [],
      },
    });
    picked.value = [];
    met.value = null;
    meetings.value = [];
    done.value = `Saved ${new Intl.ListFormat('en-GB').format(saved)}`;
    emit('changed');
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const removing = ref<Upload | null>(null);
const removeError = ref<string | null>(null);
async function remove() {
  busy.value = true;
  removeError.value = null;
  try {
    await api(`/procurement/uploads/${removing.value!.id}`, { method: 'DELETE' });
    removing.value = null;
    done.value = null;
    emit('changed');
  } catch (e) {
    removeError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <p v-if="done" class="notice" role="status">{{ done }}</p>
  <ErrorBox v-for="e in errors" :key="e" :error="e" />

  <label
    class="mb-4 flex cursor-pointer flex-col items-center rounded-[18px] border border-dashed px-6 py-10 text-center transition-colors duration-150 ease-hm focus-within:outline-2 focus-within:outline-good hover:border-ink-3"
    :class="over ? 'border-good bg-good-soft' : 'border-line-strong bg-card'"
    @dragover.prevent="over = true"
    @dragleave="over = false"
    @drop.prevent="pick($event.dataTransfer?.files)"
  >
    <FileUp :size="24" :stroke-width="1.5" class="text-ink-2" />
    <span class="mt-3 font-medium">Choose the weekly reports, or drop them here</span>
    <span class="mt-1 text-[13px] text-ink-3">Pending PRs and Pending POs, as exported from Oracle (.xlsx), one or both at once</span>
    <input type="file" accept=".xlsx" multiple class="sr-only" :disabled="busy" @change="choose" />
  </label>

  <form v-if="picked.length" class="card mb-6" @submit.prevent="save">
    <div v-for="p in picked" :key="p.kind" class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-5 py-4">
      <div class="min-w-0 flex-1 basis-60">
        <p class="font-medium">{{ REPORT_NAME[p.kind] }}</p>
        <p class="truncate text-[13px] text-ink-3">{{ p.name }} · {{ fmt(p.lines) }} {{ p.lines === 1 ? 'row' : 'rows' }}</p>
        <p v-if="existing(p)" class="text-[13px] text-tan-ink">Replaces the report already saved for this date</p>
      </div>
      <label class="flex items-center gap-2 text-[13px] text-ink-2">Report date<input v-model="p.date" type="date" class="input w-40" required :max="todayLocal()" /></label>
      <button type="button" class="btn btn-quiet btn-icon btn-sm" :aria-label="`Leave out ${p.name}`" @click="picked = picked.filter((x) => x !== p)"><X :size="16" :stroke-width="1.5" /></button>
    </div>

    <fieldset class="border-b border-line px-5 py-5">
      <template v-if="answered && !met">
        <legend class="sr-only">Supplier meetings</legend>
        <p class="font-medium">Supplier meetings</p>
        <p class="mt-1 mb-3 text-[13px] text-ink-2">{{ answered.had_meetings ? 'You already added meetings for this week' : 'You already said there were no meetings this week' }}</p>
        <button type="button" class="btn btn-quiet btn-sm" @click="answer(true)"><Plus :size="14" :stroke-width="1.5" />Add {{ answered.had_meetings ? 'another' : 'a' }} meeting</button>
      </template>
      <template v-else>
        <legend class="float-left mb-3 w-full font-medium">Did you meet any suppliers this week?</legend>
        <div class="clear-both flex gap-2">
          <label v-for="o in [{ v: true, l: 'Yes' }, { v: false, l: 'No' }]" :key="o.l" class="btn min-w-20 cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-good" :class="met === o.v ? '' : 'btn-quiet'">
            <input type="radio" name="met" class="sr-only" required :checked="met === o.v" @change="answer(o.v)" />{{ o.l }}
          </label>
        </div>
      </template>
      <template v-if="met">
        <section v-for="(m, i) in meetings" :key="m.key" class="mt-5 border-t border-line pt-5" :aria-label="`Meeting ${i + 1}`">
          <div v-if="meetings.length > 1" class="mb-3 flex items-center justify-between">
            <p class="text-sm font-medium">Meeting {{ i + 1 }}</p>
            <button type="button" class="btn btn-quiet btn-icon btn-sm" :aria-label="`Leave out meeting ${i + 1}`" title="Leave out" @click="meetings.splice(i, 1)"><X :size="16" :stroke-width="1.5" /></button>
          </div>
          <MeetingFields v-model="m.form" :suppliers="data.suppliers" />
        </section>
        <button type="button" class="btn btn-quiet btn-sm mt-4" @click="addMeeting"><Plus :size="14" :stroke-width="1.5" />Add another supplier</button>
      </template>
    </fieldset>
    <ErrorBox :error="saveError" class="mx-5 mt-4 mb-0" />
    <div class="flex justify-end px-5 py-4"><button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save and update dashboard' }}</button></div>
  </form>

  <section v-if="data.uploads.length" class="card relative overflow-x-auto">
    <h2 class="px-5 pt-5 pb-2 text-[17px] font-semibold">Saved reports</h2>
    <div class="px-2 pb-2">
      <table class="table min-w-[720px]">
        <thead><tr><th>Report date</th><th>Report</th><th class="num">Pending</th><th class="num">Rows</th><th>Uploaded</th><th /></tr></thead>
        <tbody>
          <tr v-for="u in data.uploads" :key="u.id">
            <td class="whitespace-nowrap">{{ fmtDate(u.report_date) }}</td>
            <td class="py-2">{{ REPORT_NAME[u.kind] }}<p class="text-[13px] text-ink-3">{{ u.file_name }}</p></td>
            <td class="num">{{ fmt(u.documents) }}</td>
            <td class="num">{{ fmt(u.lines) }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ fmtDateTime(u.uploaded_at) }}<p class="text-[13px] text-ink-3">{{ u.uploaded_by_name }}</p></td>
            <td class="w-10"><button class="btn btn-quiet btn-icon btn-sm" :aria-label="`Remove ${REPORT_NAME[u.kind]} of ${fmtDate(u.report_date)}`" title="Remove" @click="((removing = u), (removeError = null))"><Trash2 :size="16" :stroke-width="1.5" /></button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <Modal v-if="removing" title="Remove report" @close="removing = null">
    <ErrorBox :error="removeError" />
    <p class="mb-5">Remove the {{ REPORT_NAME[removing.kind] }} report of {{ fmtDate(removing.report_date) }}? The dashboard goes back to the report before it.</p>
    <div class="flex justify-end gap-2">
      <button class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="remove">Remove</button>
    </div>
  </Modal>
</template>
