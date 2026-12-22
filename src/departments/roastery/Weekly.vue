<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import { Download } from 'lucide-vue-next';
import { auth } from '@/auth';
import { exportWorkbook } from '@/excel';
import { addDays, fmt, fmtDay, todayLocal, weekLabel, weekNumber } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { roasteryWeekSheets, weekExportTitle } from './export';
import WeekOverview from './WeekOverview.vue';
import { utilisation, type Week } from './types';

const { data, error, reload } = useLoad(() => api<{ weeks: Week[] }>(`/roastery/weeks?today=${todayLocal()}&from=2024-04-21`));
const weeks = computed(() => data.value?.weeks ?? []);
// The report shows one week: ?week= from the link, else the last complete week.
const route = useRoute();
const router = useRouter();
const current = computed(() => addDays(todayLocal(), -new Date(`${todayLocal()}T00:00:00Z`).getUTCDay()));
const selected = computed(() => {
  const q = String(route.query.week ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(q) && new Date(`${q}T00:00:00Z`).getUTCDay() === 0 && q <= current.value ? q : addDays(current.value, -7);
});
const pick = (w: string) => router.replace({ query: { ...route.query, week: w } });
function show(w: string) {
  pick(w);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
const diff = (w: Week) => (w.weekly_tons && w.output_tons ? ((w.output_tons - w.weekly_tons) / w.weekly_tons) * 100 : null);

// Export one week: summary, production by day, stock, counts, orders due and the activity log.
const exporting = ref<string | null>(null);
const exportError = ref<string | null>(null);
async function exportWeek(w: Week) {
  exporting.value = w.week_start;
  exportError.value = null;
  try {
    const by = auth.user!.role === 'admin' ? 'Admin export' : `Exported by ${auth.user!.name}`;
    await exportWorkbook(weekExportTitle(w.week_start), by, await roasteryWeekSheets(w.week_start));
  } catch (e) {
    exportError.value = (e as Error).message;
  } finally {
    exporting.value = null;
  }
}

const form = ref<{ week_start: string; weekly_tons: string; planned_tons: string; rejected_batches: string; note: string } | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);
const str = (v: number | null | undefined) => (v == null ? '' : String(v));
function open(w: Week) {
  formError.value = null;
  form.value = { week_start: w.week_start, weekly_tons: str(w.weekly_tons), planned_tons: str(w.planned_tons), rejected_batches: str(w.rejected_batches), note: w.note ?? '' };
}
async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const f = form.value!;
    const n = (v: string) => (v === '' ? null : Number(v));
    await api(`/roastery/weeks/${f.week_start}`, {
      method: 'PUT',
      body: { weekly_tons: n(f.weekly_tons), planned_tons: n(f.planned_tons), rejected_batches: n(f.rejected_batches), note: f.note },
    });
    form.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <WeekOverview :week="selected" :latest="current" @week="pick" />
  <ErrorBox :error="error ?? exportError" />
  <h2 class="mb-2 text-[17px] font-medium">All weeks</h2>
  <p class="mb-4 max-w-3xl text-ink-2">
    Weeks run Sunday to Saturday. Output is worked out from daily production. Weekly tons, planned tons and rejected batches are typed in,
    as in the old weekly report. Utilisation = weekly tons ÷ planned tons. Export gives everything that happened in that week.
  </p>
  <div class="card overflow-x-auto">
    <table class="table">
      <thead>
        <tr>
          <th>Week</th>
          <th class="num">Output</th>
          <th class="num">Weekly tons</th>
          <th class="num">Difference</th>
          <th class="num">Planned</th>
          <th class="num">Utilisation</th>
          <th class="num">Rejected batches</th>
          <th />
        </tr>
      </thead>
      <tbody>
        <tr v-for="w in weeks" :key="w.week_start" :class="w.week_start === selected ? 'bg-raised/60' : ''">
          <td class="whitespace-nowrap">
            <button class="text-left hover:text-good" @click="show(w.week_start)">{{ weekLabel(w.week_start) }}</button> <span class="text-ink-3">{{ weekNumber(w.week_start).year }}</span>
            <p class="text-[13px] text-ink-3">{{ fmtDay(w.week_start) }} – {{ fmtDay(addDays(w.week_start, 6)) }}</p>
          </td>
          <td class="num">{{ w.output_tons ? `${fmt(w.output_tons, 1)} t` : '—' }}</td>
          <td class="num">{{ w.weekly_tons != null ? `${fmt(w.weekly_tons, 1)} t` : '—' }}</td>
          <td class="num text-ink-3">{{ diff(w) == null ? '' : `${diff(w)! > 0 ? '+' : ''}${fmt(diff(w), 0)}%` }}</td>
          <td class="num">{{ w.planned_tons != null ? `${fmt(w.planned_tons, 1)} t` : '—' }}</td>
          <td class="num">{{ utilisation(w.weekly_tons, w.planned_tons) == null ? '—' : `${fmt(utilisation(w.weekly_tons, w.planned_tons), 0)}%` }}</td>
          <td class="num" :class="w.rejected_batches ? 'text-bad' : ''">{{ w.rejected_batches ?? '—' }}</td>
          <td class="text-right whitespace-nowrap">
            <button class="btn btn-quiet btn-sm" :disabled="exporting !== null" :aria-label="`Export ${weekLabel(w.week_start, true)}`" @click="exportWeek(w)">
              <Download :size="14" :stroke-width="1.5" />{{ exporting === w.week_start ? 'Exporting…' : 'Export' }}
            </button>
            <button class="btn btn-quiet btn-sm ml-1" @click="open(w)">Edit</button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="form" :title="`${weekLabel(form.week_start)}, ${fmtDay(form.week_start)} – ${fmtDay(addDays(form.week_start, 6))}`" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="wt">Weekly tons</label><input id="wt" v-model="form.weekly_tons" class="input" type="number" min="0" step="any" /></div>
        <div class="field"><label class="label" for="wp">Planned tons</label><input id="wp" v-model="form.planned_tons" class="input" type="number" min="0" step="any" /></div>
        <div class="field"><label class="label" for="wr">Rejected batches</label><input id="wr" v-model="form.rejected_batches" class="input" type="number" min="0" step="1" /></div>
      </div>
      <div class="field"><label class="label" for="wn">Note</label><input id="wn" v-model="form.note" class="input" maxlength="500" placeholder="Optional" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
