<script setup lang="ts">
// Maintenance: planned jobs with when they started and ended, and each time a machine was down.
import { computed, onBeforeUnmount, ref } from 'vue';
import { Pencil, Plus, Settings2 } from 'lucide-vue-next';
import { api, ApiError } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, fmtDateTime, saudiNow } from '@/format';
import { downtimeHours, duration, jobStatus, type JobKind } from '../../../worker/maintenance';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import type { Downtime, MaintenanceData, MaintJob, RoastMachine } from './types';

// Saudi time, like the API. Kept current, so still-down hours grow and the day rolls over on a page left open.
const now = ref(saudiNow());
const tick = setInterval(() => (now.value = saudiNow()), 60_000);
onBeforeUnmount(() => clearInterval(tick));
const today = computed(() => now.value.slice(0, 10));
const month = computed(() => now.value.slice(0, 7));
const { data, error, reload } = useLoad(() => {
  now.value = saudiNow();
  return api<MaintenanceData>('/roastery/maintenance');
});

// ---------- jobs ----------
const jobs = computed(() => (data.value?.jobs ?? []).map((j) => ({ ...j, status: jobStatus(j.planned_date, j.started_at, j.ended_at, today.value) })));
const overdue = computed(() => jobs.value.filter((j) => j.status.kind === 'overdue').length);
const dueSoon = computed(() => jobs.value.filter((j) => j.status.kind === 'due' || j.status.kind === 'upcoming').filter((j) => j.status.days <= 7).length);
const done = computed(() => jobs.value.filter((j) => j.ended_at));
const onTime = computed(() => done.value.filter((j) => j.status.kind === 'done').length);

type JobFilter = 'open' | 'done' | 'all';
const jobFilter = ref<JobFilter>('open');
const jobFilters: { key: JobFilter; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'done', label: 'Done' },
  { key: 'all', label: 'All' },
];
// Open jobs soonest first (overdue on top); done jobs most recent first.
const shownJobs = computed(() => {
  const open = jobs.value.filter((j) => !j.ended_at).sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  const closed = done.value.slice().sort((a, b) => b.ended_at!.localeCompare(a.ended_at!));
  return jobFilter.value === 'open' ? open : jobFilter.value === 'done' ? closed : [...open, ...closed];
});
const tone: Record<JobKind, string> = { done: 'badge badge-good', late: 'badge badge-bad', running: 'badge badge-tan', overdue: 'badge badge-bad', due: 'badge badge-tan', upcoming: 'badge' };

// ---------- downtime ----------
const downtime = computed(() =>
  (data.value?.downtime ?? []).map((d) => ({ ...d, hours: Math.max(0, downtimeHours(d.down_at, d.up_at ?? now.value)) })),
);
const stillDown = computed(() => downtime.value.filter((d) => !d.up_at));
const thisMonth = computed(() => downtime.value.filter((d) => d.down_at.slice(0, 7) === month.value));
const monthHours = computed(() => thisMonth.value.reduce((s, d) => s + d.hours, 0));
const byMachine = computed(() => {
  const m = new Map<string, number>();
  for (const d of thisMonth.value) m.set(d.machine, (m.get(d.machine) ?? 0) + d.hours);
  return [...m].sort((a, b) => b[1] - a[1]);
});
const hrs = (h: number) => `${fmt(h, h % 1 ? 1 : 0)} h`;

// Machine names to pick from: the roasters, then any other name used before.
const machines = computed(() => [...new Set([...(data.value?.machines ?? []), ...(data.value?.jobs ?? []).map((j) => j.machine), ...(data.value?.downtime ?? []).map((d) => d.machine)])]);

const busy = ref(false);
const formError = ref<string | null>(null);
async function run(fn: () => Promise<unknown>) {
  busy.value = true;
  formError.value = null;
  try {
    await fn();
    jobForm.value = null;
    downForm.value = null;
    await reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- job form ----------
interface JobForm { id: number; machine: string; job: string; planned_date: string; started_at: string; ended_at: string; done_by: string; note: string }
const jobForm = ref<JobForm | null>(null);
// "Start now" fills in the start time, "End now" the end time; both open the form so the time can be corrected.
function openJob(j?: MaintJob, stamp?: 'start' | 'end') {
  formError.value = null;
  now.value = saudiNow(); // the time limits below match the time filled in
  jobForm.value = j
    ? {
        id: j.id,
        machine: j.machine,
        job: j.job,
        planned_date: j.planned_date,
        started_at: j.started_at ?? (stamp === 'start' ? now.value : ''),
        ended_at: j.ended_at ?? (stamp === 'end' ? now.value : ''),
        done_by: j.done_by,
        note: j.note,
      }
    : { id: 0, machine: machines.value[0] ?? '', job: '', planned_date: today.value, started_at: '', ended_at: '', done_by: '', note: '' };
}
const formTook = computed(() => {
  const f = jobForm.value;
  return f && f.started_at && f.ended_at && f.ended_at >= f.started_at ? duration(f.started_at, f.ended_at) : null;
});
function saveJob() {
  const f = jobForm.value!;
  const body = { machine: f.machine, job: f.job, planned_date: f.planned_date, started_at: f.started_at || null, ended_at: f.ended_at || null, done_by: f.done_by, note: f.note };
  return run(() => (f.id ? api(`/roastery/maint-jobs/${f.id}`, { method: 'PATCH', body }) : api('/roastery/maint-jobs', { body })));
}
function removeJob() {
  const f = jobForm.value!;
  if (confirm(`Delete the job ${f.job}?`)) run(() => api(`/roastery/maint-jobs/${f.id}`, { method: 'DELETE' }));
}

// ---------- downtime form ----------
interface DownForm { id: number; machine: string; down_at: string; up_at: string; reason: string; fix: string; note: string }
const downForm = ref<DownForm | null>(null);
function openDown(d?: Downtime, backUp = false) {
  formError.value = null;
  now.value = saudiNow(); // the time limits below match the time filled in
  downForm.value = d
    ? { id: d.id, machine: d.machine, down_at: d.down_at, up_at: d.up_at ?? (backUp ? now.value : ''), reason: d.reason, fix: d.fix, note: d.note }
    : { id: 0, machine: machines.value[0] ?? '', down_at: now.value, up_at: '', reason: '', fix: '', note: '' };
}
const formHours = computed(() => {
  const f = downForm.value;
  return f && f.down_at && f.up_at && f.up_at > f.down_at ? downtimeHours(f.down_at, f.up_at) : null;
});
function saveDown() {
  const f = downForm.value!;
  const body = { machine: f.machine, down_at: f.down_at, up_at: f.up_at || null, reason: f.reason, fix: f.fix, note: f.note };
  return run(() => (f.id ? api(`/roastery/downtime/${f.id}`, { method: 'PATCH', body }) : api('/roastery/downtime', { body })));
}
function removeDown() {
  const f = downForm.value!;
  if (confirm(`Delete this downtime of ${f.machine}?`)) run(() => api(`/roastery/downtime/${f.id}`, { method: 'DELETE' }));
}
// ---------- the machine list (the names jobs and downtime pick from) ----------
/** sent: a new machine whose save got no answer, so it may already be stored. */
interface MachineForm { sent?: boolean; id: number; name: string; batch_capacity_kg: string | number; note: string; active: boolean }
const machineList = ref<MachineForm[] | null>(null);
// What each machine looked like when loaded or last saved, so Save sends only rows that changed since.
let saved = new Map<number, string>();
const machineError = ref<string | null>(null);
const machineBusy = ref(false);
const s = (v: number | null) => (v == null ? '' : String(v));
const n = (v: string | number) => (v === '' || v == null ? null : Number(v));
const norm = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'number' ? String(x) : x));
const loadMachines = async (): Promise<MachineForm[]> =>
  (await api<{ machines: RoastMachine[] }>('/roastery/machines')).machines.map((m) => ({ id: m.id, name: m.name, batch_capacity_kg: s(m.batch_capacity_kg), note: m.note, active: !!m.active }));
async function openMachines() {
  machineError.value = null;
  try {
    machineList.value = await loadMachines();
    saved = new Map(machineList.value.map((m) => [m.id, norm(m)]));
  } catch (e) {
    error.value = (e as Error).message;
  }
}
async function saveMachines() {
  machineBusy.value = true;
  machineError.value = null;
  try {
    const rows = machineList.value!;
    // Checked before anything is sent, so a repeated name does not leave the list half saved.
    const names = rows.map((m) => m.name.trim()).filter(Boolean);
    const twice = names.find((x, i) => names.indexOf(x) !== i);
    if (twice) throw new Error(`${twice} is in the list twice. Give each machine its own name, for example with its serial number.`);
    // The last save lost its connection: machines that were stored after all are matched up, not added again.
    if (rows.some((m) => m.sent)) {
      const stored = await loadMachines();
      for (const m of rows.filter((x) => x.sent)) {
        const it = stored.find((x) => x.name === m.name.trim() && !rows.some((y) => y.id === x.id));
        if (it) {
          m.id = it.id;
          saved.set(it.id, norm(it));
        }
        delete m.sent;
      }
    }
    for (const m of rows) {
      if (m.id ? saved.get(m.id) === norm(m) : !m.name.trim()) continue;
      const body = { name: m.name, batch_capacity_kg: n(m.batch_capacity_kg), note: m.note, active: m.active };
      if (m.id) await api(`/roastery/machines/${m.id}`, { method: 'PATCH', body });
      else {
        m.sent = true;
        try {
          m.id = (await api<{ machine: { id: number } }>('/roastery/machines', { body })).machine.id;
          delete m.sent;
        } catch (e) {
          if (e instanceof ApiError && e.status) delete m.sent; // the server answered, so nothing was stored
          throw e;
        }
      }
      saved.set(m.id, norm(m)); // only this row: a later failure leaves the rest to be sent again
    }
    machineList.value = null;
    await reload();
  } catch (e) {
    machineError.value = (e as Error).message;
  } finally {
    machineBusy.value = false;
  }
}
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Overdue jobs" :value="overdue" :detail="overdue ? 'Past their planned date' : 'Nothing overdue'" :tone="overdue ? 'bad' : 'good'" />
      <StatCard label="Due in 7 days" :value="dueSoon" detail="Planned jobs coming up" />
      <StatCard label="Done on time" :value="done.length ? Math.round((onTime / done.length) * 100) : null" unit="%" :detail="done.length ? `${fmt(onTime)} of ${fmt(done.length)} done jobs` : 'No jobs done yet'" />
      <StatCard
        label="Downtime this month"
        :value="Math.round(monthHours * 10) / 10"
        :decimals="monthHours % 1 ? 1 : 0"
        unit="h"
        :detail="stillDown.length ? `${stillDown.map((d) => d.machine).join(', ')} still down` : `${fmt(thisMonth.length)} ${thisMonth.length === 1 ? 'stop' : 'stops'}`"
        :tone="stillDown.length ? 'bad' : undefined"
      />
    </div>

    <!-- jobs -->
    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <h2 class="text-[17px] font-medium">Maintenance jobs</h2>
        <div class="no-scrollbar flex overflow-x-auto rounded-[10px] border border-line-strong bg-card p-0.5" role="group" aria-label="Jobs to show">
          <button v-for="f in jobFilters" :key="f.key" class="h-8 shrink-0 rounded-lg px-3 text-[13px] transition-colors" :class="jobFilter === f.key ? 'bg-ink text-white' : 'text-ink-2 hover:bg-raised'" @click="jobFilter = f.key">{{ f.label }}</button>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="btn btn-quiet" @click="openMachines"><Settings2 :size="16" :stroke-width="1.5" />Machines</button>
        <button class="btn" @click="openJob()"><Plus :size="16" :stroke-width="1.5" />Add job</button>
      </div>
    </div>
    <section class="card relative mb-8 overflow-x-auto">
      <table class="table min-w-[1040px] text-[13px]">
        <thead>
          <tr><th>Machine</th><th>Job</th><th>Planned</th><th>Started</th><th>Ended</th><th class="num">Took</th><th>Status</th><th>Done by</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
        </thead>
        <tbody>
          <tr v-for="j in shownJobs" :key="j.id">
            <td class="whitespace-nowrap">{{ j.machine }}</td>
            <td class="whitespace-normal">
              <span class="text-sm">{{ j.job }}</span>
              <p v-if="j.note" class="max-w-sm text-ink-3">{{ j.note }}</p>
            </td>
            <td class="whitespace-nowrap text-ink-2">{{ fmtDate(j.planned_date) }}</td>
            <td class="whitespace-nowrap text-ink-2">
              <template v-if="j.started_at">{{ fmtDateTime(j.started_at) }}</template>
              <button v-else class="btn btn-quiet btn-sm" @click="openJob(j, 'start')">Start now</button>
            </td>
            <td class="whitespace-nowrap text-ink-2">
              <template v-if="j.ended_at">{{ fmtDateTime(j.ended_at) }}</template>
              <button v-else-if="j.started_at" class="btn btn-quiet btn-sm" @click="openJob(j, 'end')">End now</button>
              <template v-else>—</template>
            </td>
            <td class="num whitespace-nowrap">
              <span v-if="j.started_at && j.ended_at" class="text-sm font-medium">{{ duration(j.started_at, j.ended_at) }}</span>
              <span v-else-if="j.started_at" class="text-ink-2">{{ duration(j.started_at, now) }} so far</span>
              <span v-else class="text-ink-3">—</span>
            </td>
            <td><span :class="tone[j.status.kind]">{{ j.status.label }}</span></td>
            <td>{{ j.done_by }}</td>
            <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit ${j.job}`" @click="openJob(j)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!shownJobs.length">
            <td colspan="9" class="text-ink-3">{{ jobs.length ? (jobFilter === 'open' ? 'No open jobs' : 'No jobs done yet') : 'No jobs yet. Add the maintenance you plan for each machine.' }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- downtime -->
    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-[17px] font-medium">Machine downtime</h2>
        <p v-if="byMachine.length" class="text-[13px] text-ink-2">This month: <template v-for="([m, h], i) in byMachine" :key="m">{{ i ? ' · ' : '' }}{{ m }} {{ hrs(h) }}</template></p>
      </div>
      <button class="btn" @click="openDown()"><Plus :size="16" :stroke-width="1.5" />Log downtime</button>
    </div>
    <section class="card relative overflow-x-auto">
      <table class="table min-w-[900px] text-[13px]">
        <thead>
          <tr><th>Machine</th><th>Went down</th><th>Back up</th><th class="num">Hours down</th><th>Reason</th><th>What fixed it</th><th class="w-10"><span class="sr-only">Edit</span></th></tr>
        </thead>
        <tbody>
          <tr v-for="d in downtime" :key="d.id">
            <td class="whitespace-nowrap">{{ d.machine }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ fmtDateTime(d.down_at) }}</td>
            <td class="whitespace-nowrap text-ink-2">
              <template v-if="d.up_at">{{ fmtDateTime(d.up_at) }}</template>
              <button v-else class="btn btn-quiet btn-sm" @click="openDown(d, true)">Back up now</button>
            </td>
            <td class="num">
              <span class="text-sm font-medium" :class="!d.up_at && 'text-bad'">{{ hrs(d.hours) }}</span>
              <p v-if="!d.up_at" class="text-bad">Still down</p>
            </td>
            <td class="whitespace-normal">
              {{ d.reason }}
              <p v-if="d.note" class="max-w-xs text-ink-3">{{ d.note }}</p>
            </td>
            <td class="whitespace-normal">{{ d.fix }}</td>
            <td><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Edit downtime of ${d.machine}`" @click="openDown(d)"><Pencil :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!downtime.length">
            <td colspan="7" class="text-ink-3">No downtime logged. Log each time a machine stops.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <datalist id="machines"><option v-for="m in machines" :key="m" :value="m" /></datalist>
  </template>

  <Modal v-if="jobForm" :title="jobForm.id ? 'Edit job' : 'Add maintenance job'" @close="jobForm = null">
    <form @submit.prevent="saveJob">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-x-3">
        <div class="field"><label class="label" for="jm">Machine</label><input id="jm" v-model="jobForm.machine" class="input" list="machines" required maxlength="80" /></div>
        <div class="field"><label class="label" for="jp">Planned date</label><input id="jp" v-model="jobForm.planned_date" class="input" type="date" required /></div>
      </div>
      <div class="field"><label class="label" for="jj">Job</label><input id="jj" v-model="jobForm.job" class="input" required maxlength="200" placeholder="For example Chaff collector cleaning" /></div>
      <div class="grid grid-cols-2 gap-x-3">
        <div class="field">
          <label class="label" for="js">Started</label><input id="js" v-model="jobForm.started_at" class="input" type="datetime-local" :max="now" />
          <p class="hint">Leave empty until it starts</p>
        </div>
        <div class="field">
          <label class="label" for="je">Ended</label><input id="je" v-model="jobForm.ended_at" class="input" type="datetime-local" :min="jobForm.started_at" :max="now" />
          <p class="hint">{{ formTook ? `Took ${formTook}` : 'Leave empty while it is going on' }}</p>
        </div>
      </div>
      <div class="field"><label class="label" for="jb">Done by</label><input id="jb" v-model="jobForm.done_by" class="input" maxlength="80" /></div>
      <div class="field"><label class="label" for="jn">Note</label><input id="jn" v-model="jobForm.note" class="input" maxlength="500" placeholder="Optional" /></div>
      <div class="flex items-center justify-between gap-2">
        <button v-if="jobForm.id" type="button" class="btn btn-quiet text-bad" :disabled="busy" @click="removeJob">Delete</button>
        <span v-else />
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="jobForm = null">Cancel</button>
          <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
    </form>
  </Modal>

  <Modal v-if="downForm" :title="downForm.id ? 'Edit downtime' : 'Log downtime'" @close="downForm = null">
    <form @submit.prevent="saveDown">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="dm">Machine</label><input id="dm" v-model="downForm.machine" class="input" list="machines" required maxlength="80" /></div>
      <div>
        <div class="field"><label class="label" for="dd">Went down</label><input id="dd" v-model="downForm.down_at" class="input" type="datetime-local" required :max="now" /></div>
        <div class="field">
          <label class="label" for="du">Back up</label><input id="du" v-model="downForm.up_at" class="input" type="datetime-local" :min="downForm.down_at" :max="now" />
          <p class="hint">{{ formHours != null ? `Down ${hrs(formHours)}` : 'Leave empty while it is still down' }}</p>
        </div>
      </div>
      <div class="field"><label class="label" for="dr">Reason</label><input id="dr" v-model="downForm.reason" class="input" required maxlength="300" placeholder="For example Burner did not ignite" /></div>
      <div class="field"><label class="label" for="df">What fixed it</label><input id="df" v-model="downForm.fix" class="input" maxlength="300" placeholder="Optional" /></div>
      <div class="field"><label class="label" for="dn">Note</label><input id="dn" v-model="downForm.note" class="input" maxlength="500" placeholder="Optional" /></div>
      <div class="flex items-center justify-between gap-2">
        <button v-if="downForm.id" type="button" class="btn btn-quiet text-bad" :disabled="busy" @click="removeDown">Delete</button>
        <span v-else />
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="downForm = null">Cancel</button>
          <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
    </form>
  </Modal>

  <Modal v-if="machineList" title="Machines" wide @close="machineList = null">
    <form @submit.prevent="saveMachines">
      <p class="mb-4 text-[13px] text-ink-2">The machines you can pick for a job or a stop.</p>
      <div class="overflow-x-auto">
        <table class="table min-w-[440px] text-[13px]">
          <thead><tr><th>Name</th><th>Note</th><th class="w-16">In use</th></tr></thead>
          <tbody>
            <tr v-for="(m, i) in machineList" :key="m.id || `new${i}`">
              <td><input v-model="m.name" class="input h-8" maxlength="80" :required="!!m.id" aria-label="Name" /></td>
              <td><input v-model="m.note" class="input h-8" maxlength="300" aria-label="Note" /></td>
              <td><input v-model="m.active" type="checkbox" class="h-4 w-4 accent-ink" aria-label="In use" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button type="button" class="btn btn-quiet btn-sm mt-3" @click="machineList.push({ id: 0, name: '', batch_capacity_kg: '', note: '', active: true })"><Plus :size="16" :stroke-width="1.5" />Add machine</button>
      <div class="sticky -bottom-5 -mx-5 -mb-5 mt-5 border-t border-line bg-card px-5 py-4">
        <!-- By the button, so it is seen wherever the list is scrolled -->
        <ErrorBox :error="machineError" />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-quiet" @click="machineList = null">Cancel</button>
          <button class="btn" :disabled="machineBusy">{{ machineBusy ? 'Saving…' : 'Save machines' }}</button>
        </div>
      </div>
    </form>
  </Modal>
</template>
