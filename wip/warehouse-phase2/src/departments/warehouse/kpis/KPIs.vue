<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import {
  DIRECTION_LABEL, MONTHS, UNITS, fmtPct, fmtValue, fromInput, scorecard, toInput, weightTotal,
  type Direction, type Kpi, type KpiData, type KpiValue, type Status, type Unit,
} from './types';

const thisMonth = todayLocal().slice(0, 7);
const year = ref(''); // blank: the API picks the latest year with values
const { data, error, reload } = useLoad(() => api<KpiData>(`/warehouse/kpis${year.value ? `?year=${year.value}` : ''}`), [year]);
const shown = computed(() => data.value?.year ?? '');
const firstYear = computed(() => data.value?.years[0] ?? shown.value);

// What is typed in each month cell, keyed "kpiId:YYYY-MM". The scorecard follows it as you type.
const cells = ref<Record<string, string>>({});
const unitOf = (id: number) => data.value?.kpis.find((k) => k.id === id)?.unit ?? 'number';
watch(data, (d) => {
  const next: Record<string, string> = {};
  for (const v of d?.values ?? []) next[`${v.kpi_id}:${v.month}`] = toInput(v.value, unitOf(v.kpi_id));
  cells.value = next;
});
const monthKey = (i: number) => `${shown.value}-${String(i + 1).padStart(2, '0')}`;
const values = computed<KpiValue[]>(() =>
  Object.entries(cells.value).flatMap(([key, s]) => {
    const [id, month] = key.split(':');
    const v = fromInput(s, unitOf(Number(id)));
    return typeof v === 'number' ? [{ kpi_id: Number(id), month, value: v }] : [];
  }),
);
const card = computed(() => (data.value ? scorecard(data.value.kpis, values.value, shown.value) : null));
const activeWeights = computed(() => weightTotal((data.value?.kpis ?? []).filter((k) => k.active)));
const weightsOff = computed(() => Math.abs(activeWeights.value - 1) > 1e-9);
const lastMonth = computed(() => {
  const months = values.value.map((v) => v.month).sort();
  return months.length ? MONTHS[Number(months[months.length - 1].slice(5)) - 1] : null;
});

const saveError = ref<string | null>(null);
const savedKey = ref<string | null>(null);
async function save(k: Kpi, i: number) {
  const key = `${k.id}:${monthKey(i)}`;
  const v = fromInput(cells.value[key] ?? '', k.unit);
  saveError.value = null;
  if (v === 'bad') {
    saveError.value = `${k.name}, ${MONTHS[i]}: enter a number, or leave it blank.`;
    return;
  }
  try {
    await api(`/warehouse/kpis/values/${k.id}/${monthKey(i)}`, { method: 'PUT', body: { value: v } });
    // No reload: the cell already shows what was saved, and a reload would wipe what is typed elsewhere.
    savedKey.value = key;
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}

const pill = (s: Status | null) => (s === 'Green' ? 'badge-good' : s === 'Yellow' ? 'badge-tan' : s === 'Red' ? 'badge-bad' : '');

// ---------- add / edit a KPI ----------
interface Form { id?: number; category: string; goal: string; name: string; unit: Unit; direction: Direction; target: string; weight: string; sort_order: number; notes: string; active: number }
const editing = ref<Form | null>(null);
const busy = ref(false);
const formError = ref<string | null>(null);
const categories = computed(() => [...new Set((data.value?.kpis ?? []).map((k) => k.category))]);
function openKpi(k?: Kpi) {
  formError.value = null;
  const sort = Math.max(0, ...(data.value?.kpis ?? []).map((x) => x.sort_order)) + 1;
  editing.value = k
    ? { ...k, target: toInput(k.target, k.unit), weight: toInput(k.weight, 'pct') }
    : { category: '', goal: '', name: '', unit: 'pct', direction: 'higher', target: '', weight: '', sort_order: sort, notes: '', active: 1 };
}
async function send(id: number | undefined, payload: Record<string, unknown>) {
  busy.value = true;
  formError.value = null;
  try {
    if (id) await api(`/warehouse/kpis/defs/${id}`, { method: 'PATCH', body: payload });
    else await api('/warehouse/kpis/defs', { body: payload });
    editing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function saveKpi() {
  const f = editing.value!;
  const target = fromInput(f.target, f.unit);
  const weight = fromInput(f.weight, 'pct');
  if (typeof target !== 'number') return (formError.value = 'Target must be a number.');
  if (typeof weight !== 'number') return (formError.value = 'Weight must be a number between 0 and 100.');
  const { id, ...rest } = f;
  send(id, { ...rest, target, weight });
}
</script>

<template>
  <ErrorBox :error="error ?? saveError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous year" :disabled="!shown || shown <= firstYear" @click="year = String(Number(shown) - 1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[80px] text-center font-medium tabular-nums">{{ shown || '…' }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next year" :disabled="!shown || shown >= thisMonth.slice(0, 4)" @click="year = String(Number(shown) + 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <p class="text-ink-2">Enter each month's actual. Changes save when you leave a cell.</p>
  </div>

  <div v-if="card" class="card card-pad mb-4 flex flex-wrap items-end justify-between gap-6">
    <div>
      <p class="text-[13px] text-ink-2">Overall achievement {{ shown }}</p>
      <p class="mt-2 text-[44px] leading-none font-medium tabular-nums">
        <template v-if="card.overall == null">—</template>
        <template v-else><NumberTicker :value="card.overall * 100" :decimal-places="1" :duration="700" /><span class="ml-1 text-xl text-ink-2">%</span></template>
      </p>
      <p class="mt-2 text-[13px] text-ink-3">Weighted average of % vs target{{ lastMonth ? `, Jan to ${lastMonth}` : '' }}</p>
    </div>
    <div class="flex gap-6 text-sm">
      <p v-for="s in (['Green', 'Yellow', 'Red'] as const)" :key="s" class="flex flex-col items-start gap-1">
        <span class="badge" :class="pill(s)">{{ s }}</span>
        <span class="text-2xl font-medium tabular-nums">{{ card.counts[s] }}</span>
      </p>
    </div>
  </div>

  <p v-if="data && weightsOff" class="mb-4 rounded-lg bg-[#f2e5d2] px-4 py-3 text-sm text-tan-ink">
    The weights of the active KPIs add up to {{ fmtPct(activeWeights, 0) }}. They should add up to 100%.
  </p>

  <div v-if="card" class="card overflow-x-auto">
    <table class="table min-w-[1500px]">
      <thead>
        <tr>
          <th>Category</th>
          <th>Goal</th>
          <th class="sticky left-0 z-10 bg-card">KPI</th>
          <th class="text-right">Target</th>
          <th class="text-right">Weight</th>
          <th v-for="m in MONTHS" :key="m" class="text-right">{{ m }}</th>
          <th class="text-right">Average</th>
          <th class="text-right">% vs target</th>
          <th>Status</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in card.rows" :key="r.kpi.id" :class="r.kpi.active ? '' : 'text-ink-3'">
          <td class="text-[13px] whitespace-nowrap text-ink-2">{{ r.kpi.category }}</td>
          <td class="max-w-[180px] text-[13px] text-ink-2">{{ r.kpi.goal }}</td>
          <td class="sticky left-0 z-10 min-w-[220px] bg-card">
            <button class="group flex items-center gap-1.5 text-left" @click="openKpi(r.kpi)">
              {{ r.kpi.name }}<span v-if="!r.kpi.active" class="text-[13px]"> · removed</span>
              <Pencil :size="12" :stroke-width="1.5" class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          </td>
          <td class="num whitespace-nowrap" :title="DIRECTION_LABEL[r.kpi.direction]">
            <span class="text-ink-3">{{ r.kpi.direction === 'lower' ? '≤' : '≥' }}</span> {{ fmtValue(r.kpi.target, r.kpi.unit) }}
          </td>
          <td class="num">{{ fmtPct(r.kpi.weight, 0) }}</td>
          <td v-for="(m, i) in MONTHS" :key="m" class="px-1">
            <input
              v-model="cells[`${r.kpi.id}:${monthKey(i)}`]"
              class="input h-9 w-[72px] px-2 text-right tabular-nums"
              :class="savedKey === `${r.kpi.id}:${monthKey(i)}` ? 'border-good' : ''"
              inputmode="decimal"
              :disabled="!r.kpi.active || monthKey(i) > thisMonth"
              :aria-label="`${r.kpi.name} ${m} ${shown}`"
              @change="save(r.kpi, i)"
            />
          </td>
          <td class="num">{{ fmtValue(r.average, r.kpi.unit) }}</td>
          <td class="num font-medium">{{ fmtPct(r.pct) }}</td>
          <td><span v-if="r.status" class="badge" :class="pill(r.status)">{{ r.status }}</span></td>
          <td class="max-w-[260px] truncate text-[13px] text-ink-2" :title="r.kpi.notes">{{ r.kpi.notes }}</td>
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink">
          <td colspan="2" />
          <td class="sticky left-0 z-10 bg-card">
            <button class="inline-flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink" @click="openKpi()"><Plus :size="14" :stroke-width="1.5" />Add KPI</button>
          </td>
          <td class="num text-[13px] text-ink-2">Weights</td>
          <td class="num font-semibold" :class="weightsOff ? 'text-tan-ink' : ''">{{ fmtPct(card.weightTotal, 0) }}</td>
          <td :colspan="MONTHS.length + 2" />
          <td class="num font-semibold">{{ fmtPct(card.overall) }}</td>
          <td colspan="2" />
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing.id ? `Edit ${editing.name}` : 'Add KPI'" wide @close="editing = null">
    <form @submit.prevent="saveKpi">
      <ErrorBox :error="formError" />
      <div class="grid gap-x-4 sm:grid-cols-2">
        <div class="field">
          <label class="label" for="kc">Category</label>
          <input id="kc" v-model="editing.category" class="input" list="kpi-categories" required maxlength="80" />
          <datalist id="kpi-categories"><option v-for="c in categories" :key="c" :value="c" /></datalist>
        </div>
        <div class="field"><label class="label" for="kg">Goal</label><input id="kg" v-model="editing.goal" class="input" maxlength="200" /></div>
      </div>
      <div class="field"><label class="label" for="kn">KPI</label><input id="kn" v-model="editing.name" class="input" required maxlength="120" /></div>
      <div class="grid gap-x-4 sm:grid-cols-2">
        <div class="field">
          <label class="label" for="ku">Unit</label>
          <select id="ku" v-model="editing.unit" class="input">
            <option v-for="u in UNITS" :key="u.key" :value="u.key">{{ u.label }}</option>
          </select>
          <p class="hint">Changing the unit does not convert values already entered.</p>
        </div>
        <div class="field">
          <label class="label" for="kd">Direction</label>
          <select id="kd" v-model="editing.direction" class="input">
            <option value="higher">{{ DIRECTION_LABEL.higher }}</option>
            <option value="lower">{{ DIRECTION_LABEL.lower }}</option>
          </select>
        </div>
        <div class="field">
          <label class="label" for="kt">Target{{ editing.unit === 'pct' ? ' (%)' : editing.unit === 'sar' ? ' (SAR)' : '' }}</label>
          <input id="kt" v-model="editing.target" class="input tabular-nums" inputmode="decimal" required />
        </div>
        <div class="field">
          <label class="label" for="kw">Weight (%)</label>
          <input id="kw" v-model="editing.weight" class="input tabular-nums" inputmode="decimal" required />
          <p class="hint">Active KPIs now add up to {{ fmtPct(activeWeights, 0) }}.</p>
        </div>
      </div>
      <div class="field"><label class="label" for="ko">Order on the scorecard</label><input id="ko" v-model.number="editing.sort_order" type="number" min="0" step="1" class="input w-32 tabular-nums" /></div>
      <div class="field"><label class="label" for="kx">Notes</label><textarea id="kx" v-model="editing.notes" class="input h-24 py-2" maxlength="1000" /></div>
      <div class="flex items-center justify-between gap-2">
        <div>
          <button v-if="editing.id && editing.active" type="button" class="btn btn-danger" :disabled="busy" @click="send(editing.id, { active: false })">Remove</button>
          <button v-else-if="editing.id" type="button" class="btn btn-quiet" :disabled="busy" @click="send(editing.id, { active: true })">Put back</button>
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
          <button class="btn" :disabled="busy">Save</button>
        </div>
      </div>
      <p v-if="editing.id && editing.active" class="mt-3 text-[13px] text-ink-3">Removing keeps its values. It stays on the scorecard for years where it has values.</p>
    </form>
  </Modal>
</template>
