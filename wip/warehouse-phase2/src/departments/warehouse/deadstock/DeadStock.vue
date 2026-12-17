<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, Copy, Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtMonth, shiftMonth, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import ExpiryBars from './ExpiryBars.vue';
import {
  BASES,
  FIELD_LABELS,
  GROUPS,
  INTEGER_FIELDS,
  MONTH_FIELDS,
  STATUSES,
  actionTotals,
  asLine,
  bucketCheck,
  emptyMonth,
  lineValue,
  monthSummary,
  pct,
  reconciliation,
  type Action,
  type Bucket,
  type DeadStockData,
  type Group,
  type MonthField,
} from './types';

const BASE = '/warehouse/deadstock';
const thisMonth = todayLocal().slice(0, 7);

// No month chosen: the API answers with the latest month that has data.
const chosen = ref<string | null>(null);
const { data, error, reload } = useLoad(() => api<DeadStockData>(chosen.value ? `${BASE}?month=${chosen.value}` : BASE), [chosen]);
const shown = computed(() => data.value?.month ?? chosen.value ?? thisMonth);
const months = computed(() => data.value?.months ?? []);
const lastMonth = computed(() => [thisMonth, ...months.value].sort().at(-1)!);
const firstMonth = computed(() => months.value[0] ?? shown.value);
const go = (n: number) => (chosen.value = shiftMonth(shown.value, n));

const input = computed(() => data.value?.summary ?? emptyMonth(shown.value));
const s = computed(() => monthSummary(input.value));
const buckets = computed(() => data.value?.buckets ?? []);
const actions = computed(() => data.value?.actions ?? []);
const totals = computed(() => actionTotals(actions.value.map(asLine)));
const check = computed(() => reconciliation(totals.value.value, s.value.recoverable));
const bucketSum = computed(() => bucketCheck(buckets.value, input.value.value_at_risk));
const isEmpty = computed(() => !data.value?.summary && !buckets.value.length && !actions.value.length);
const earlier = computed(() => months.value.filter((m) => m < shown.value).at(-1) ?? null);
const groupRows = computed(() =>
  totals.value.groups.map((g) => ({ ...g, rows: actions.value.filter((a) => a.grp === g.group) })).filter((g) => g.rows.length),
);

const sar = (v: number | null | undefined) => (v == null ? '—' : `SAR ${fmt(v)}`);
const num = (v: number, d = 2) => fmt(v, Number.isInteger(v) ? 0 : d);
const basisLabel = Object.fromEntries(BASES.map((x) => [x.key, x.label]));

// ---------- saving ----------
const busy = ref(false);
const formError = ref<string | null>(null);
const pageError = ref<string | null>(null);
async function run(fn: () => Promise<unknown>, inForm = true) {
  busy.value = true;
  formError.value = null;
  pageError.value = null;
  try {
    await fn();
    await reload();
    return true;
  } catch (e) {
    (inForm ? formError : pageError).value = (e as Error).message;
    return false;
  } finally {
    busy.value = false;
  }
}
const plain = (v: string) => v.replace(/,/g, '').trim();
const str = (v: number | null | undefined) => (v == null ? '' : String(v));

// Headline figures
const figures = ref<Record<MonthField | 'note', string> | null>(null);
function openFigures() {
  formError.value = null;
  const m = input.value;
  figures.value = { ...(Object.fromEntries(MONTH_FIELDS.map((f) => [f, str(m[f])])) as Record<MonthField, string>), note: m.note };
}
async function saveFigures() {
  const f = figures.value!;
  const b = { ...Object.fromEntries(MONTH_FIELDS.map((k) => [k, plain(f[k])])), note: f.note };
  if (await run(() => api(`${BASE}/months/${shown.value}`, { method: 'PUT', body: b }))) figures.value = null;
}

async function copyEarlier() {
  await run(() => api(`${BASE}/copy`, { body: { month: shown.value } }), false);
}

// Buckets
const bucket = ref<{ id?: number; label: string; from_days: string; to_days: string; value: string } | null>(null);
function openBucket(b?: Bucket) {
  formError.value = null;
  bucket.value = b
    ? { id: b.id, label: b.label, from_days: str(b.from_days), to_days: str(b.to_days), value: str(b.value) }
    : { label: '', from_days: '', to_days: '', value: '' };
}
async function saveBucket() {
  const b = bucket.value!;
  const body = { label: b.label, from_days: plain(b.from_days), to_days: plain(b.to_days), value: plain(b.value) };
  const ok = await run(() =>
    b.id ? api(`${BASE}/buckets/${b.id}`, { method: 'PATCH', body }) : api(`${BASE}/buckets`, { body: { ...body, month: shown.value } }),
  );
  if (ok) bucket.value = null;
}

// Recovery lines
type Form = { id?: number; grp: Group; item: string; action: string; qty: string; unit_price: string; basis: string; status: string; note: string };
const line = ref<Form | null>(null);
function openLine(a?: Action, grp: Group = 'return_sell') {
  formError.value = null;
  line.value = a
    ? { id: a.id, grp: a.grp, item: a.item, action: a.action, qty: str(a.qty), unit_price: str(a.unit_price), basis: a.basis, status: a.status, note: a.note }
    : { grp, item: '', action: '', qty: '', unit_price: '', basis: grp === 'expected' ? 'expected' : 'full', status: 'pending', note: '' };
}
const preview = computed(() => {
  const q = Number(plain(line.value?.qty ?? ''));
  const p = Number(plain(line.value?.unit_price ?? ''));
  return line.value?.qty && line.value.unit_price && Number.isFinite(q) && Number.isFinite(p) ? lineValue({ qty: q, unit_price: p }) : null;
});
async function saveLine() {
  const { id, ...l } = line.value!;
  const body = { ...l, qty: plain(l.qty), unit_price: plain(l.unit_price) };
  const ok = await run(() => (id ? api(`${BASE}/actions/${id}`, { method: 'PATCH', body }) : api(`${BASE}/actions`, { body: { ...body, month: shown.value } })));
  if (ok) line.value = null;
}
async function setStatus(a: Action, status: string) {
  await run(() => api(`${BASE}/actions/${a.id}`, { method: 'PATCH', body: { status } }), false);
}

// Deleting
const removing = ref<{ kind: 'bucket' | 'line'; id: number; name: string } | null>(null);
async function remove() {
  const r = removing.value!;
  const path = r.kind === 'bucket' ? 'buckets' : 'actions';
  if (await run(() => api(`${BASE}/${path}/${r.id}`, { method: 'DELETE' }))) removing.value = null;
}
const iconBtn =
  'inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-good';
</script>

<template>
  <ErrorBox :error="error ?? pageError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous month" :disabled="shown <= firstMonth" @click="go(-1)">
        <ChevronLeft :size="16" :stroke-width="1.5" />
      </button>
      <p class="min-w-[140px] text-center font-medium">{{ fmtMonth(shown) }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next month" :disabled="shown >= lastMonth" @click="go(1)">
        <ChevronRight :size="16" :stroke-width="1.5" />
      </button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button v-if="isEmpty && earlier" class="btn btn-quiet btn-sm" :disabled="busy" @click="copyEarlier">
        <Copy :size="16" :stroke-width="1.5" />Copy buckets and lines from {{ fmtMonth(earlier) }}
      </button>
      <button class="btn btn-quiet btn-sm" @click="openFigures"><Pencil :size="16" :stroke-width="1.5" />Edit figures</button>
    </div>
  </div>

  <template v-if="data">
    <div class="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Total dead stock" :value="input.total_value" unit="SAR" :detail="input.stock_lines == null ? undefined : `${fmt(input.stock_lines)} stock lines`" />
      <StatCard label="Value at risk" :value="input.value_at_risk" unit="SAR" :detail="`${pct(s.at_risk_pct)} of total value`" />
      <StatCard label="Recoverable or consumable" :value="s.recoverable" unit="SAR" :detail="`${pct(s.recoverable_pct)} of total dead stock`" tone="good" />
      <StatCard label="Write-off (disposal)" :value="input.write_off" unit="SAR" :detail="`${pct(s.write_off_pct)} of total dead stock`" tone="bad" />
    </div>
    <div class="card mb-6 grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 text-sm lg:grid-cols-4">
      <p><span class="block text-[13px] text-ink-2">Dead stock pallets</span><span class="tabular-nums">{{ fmt(input.pallets) }}</span></p>
      <p>
        <span class="block text-[13px] text-ink-2">Pallets freed by write-off</span>
        <span class="tabular-nums">{{ fmt(input.pallets_freed) }}</span>
        <span class="ml-1 text-ink-3 tabular-nums">{{ s.space_freed_pct == null ? '' : `${fmt(s.space_freed_pct * 100, 1)}% of the space` }}</span>
      </p>
      <p><span class="block text-[13px] text-ink-2">Written off, completed</span><span class="tabular-nums">{{ sar(input.written_off_done) }}</span></p>
      <p><span class="block text-[13px] text-ink-2">Items pending disposal approval</span><span class="tabular-nums">{{ fmt(input.pending_disposal) }}</span></p>
      <p v-if="input.note" class="col-span-full text-[13px] text-ink-2">{{ input.note }}</p>
    </div>

    <!-- The one rich moment: value at risk by expiry -->
    <div class="card card-pad mb-8">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="font-semibold">Expiry urgency, value at risk (SAR)</h2>
        <button class="btn btn-quiet btn-sm" @click="openBucket()"><Plus :size="16" :stroke-width="1.5" />Add bucket</button>
      </div>
      <p v-if="!buckets.length" class="py-6 text-center text-ink-3">No expiry buckets for {{ fmtMonth(shown) }}</p>
      <ExpiryBars v-else :buckets="buckets" />
      <div v-if="buckets.length" class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p class="text-[13px] text-ink-2">
          Buckets add up to <span class="font-medium tabular-nums text-ink">{{ sar(bucketSum.total) }}</span>
          <template v-if="bucketSum.gap">, {{ fmt(Math.abs(bucketSum.gap)) }} {{ bucketSum.gap < 0 ? 'less' : 'more' }} than value at risk.</template>
          <template v-else-if="bucketSum.gap === 0">, the same as value at risk.</template>
        </p>
        <div class="flex flex-wrap gap-1">
          <span v-for="b in buckets" :key="b.id" class="inline-flex items-center">
            <button class="btn btn-quiet btn-sm border-0 px-2" :aria-label="`Edit bucket ${b.label}`" @click="openBucket(b)">{{ b.label }}</button>
            <button :class="[iconBtn, 'hover:text-bad']" :aria-label="`Delete bucket ${b.label}`" :title="`Delete bucket ${b.label}`" @click="formError = null; removing = { kind: 'bucket', id: b.id, name: b.label }">
              <Trash2 :size="14" :stroke-width="1.5" />
            </button>
          </span>
        </div>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-[17px] font-semibold">Recoverable stock: to be sold, returned to supplier or used</h2>
      <button class="btn btn-quiet btn-sm" @click="openLine()"><Plus :size="16" :stroke-width="1.5" />Add line</button>
    </div>
    <div class="card overflow-x-auto">
      <table class="table min-w-[1180px]">
        <thead>
          <tr>
            <th>Item name</th>
            <th>Recommended action</th>
            <th class="text-right">Qty</th>
            <th class="text-right">Unit price</th>
            <th class="text-right">Recoverable value (SAR)</th>
            <th>Basis</th>
            <th class="w-36">Status</th>
            <th class="w-20" />
          </tr>
        </thead>
        <tbody v-if="!actions.length">
          <tr><td colspan="8" class="py-6 text-center text-ink-3">No recovery lines for {{ fmtMonth(shown) }}</td></tr>
        </tbody>
        <tbody v-for="g in groupRows" :key="g.group">
          <tr class="bg-raised/60">
            <td colspan="2" class="font-semibold">{{ g.label }}</td>
            <td class="num font-medium">{{ fmt(g.qty) }}</td>
            <td />
            <td class="num font-semibold">{{ fmt(g.value, 2) }}</td>
            <td colspan="2" />
            <td class="pl-0 text-right">
              <button :class="[iconBtn, 'hover:text-ink']" :aria-label="`Add line to ${g.label}`" :title="`Add line to ${g.label}`" @click="openLine(undefined, g.group)">
                <Plus :size="14" :stroke-width="1.5" />
              </button>
            </td>
          </tr>
          <tr v-for="a in g.rows" :key="a.id" :class="a.status === 'pending' ? '' : 'text-ink-2'">
            <td class="max-w-[320px]">
              <button class="group flex items-center gap-1.5 text-left" @click="openLine(a)">
                {{ a.item }}<Pencil :size="12" :stroke-width="1.5" class="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
              <p v-if="a.note" class="text-xs text-ink-3">{{ a.note }}</p>
            </td>
            <td class="max-w-[300px] text-[13px]">{{ a.action }}</td>
            <td class="num">{{ num(a.qty) }}</td>
            <td class="num">{{ num(a.unit_price, 3) }}</td>
            <td class="num">{{ fmt(lineValue(a), 2) }}</td>
            <td class="text-[13px]">{{ basisLabel[a.basis] }}</td>
            <td>
              <select
                class="input h-8 px-2 text-sm"
                :class="a.status === 'done' ? 'text-good' : a.status === 'written_off' ? 'text-bad' : ''"
                :value="a.status"
                :disabled="busy"
                :aria-label="`Status of ${a.item}`"
                @change="setStatus(a, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="st in STATUSES" :key="st.key" :value="st.key">{{ st.label }}</option>
              </select>
            </td>
            <td class="pl-0 text-right">
              <button :class="[iconBtn, 'hover:text-bad']" :aria-label="`Delete ${a.item}`" :title="`Delete ${a.item}`" @click="formError = null; removing = { kind: 'line', id: a.id, name: a.item }">
                <Trash2 :size="14" :stroke-width="1.5" />
              </button>
            </td>
          </tr>
        </tbody>
        <tbody v-if="actions.length">
          <tr class="border-t-2 border-ink">
            <td colspan="2" class="font-semibold">Total recoverable</td>
            <td class="num font-medium">{{ fmt(totals.qty) }}</td>
            <td />
            <td class="num font-semibold">{{ fmt(totals.value, 2) }}</td>
            <td colspan="3" class="text-[13px] text-ink-3">
              Done {{ fmt(totals.by_status.done) }} · written off {{ fmt(totals.by_status.written_off) }}
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="actions.length && check != null" class="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4 text-[13px] text-ink-2">
        <span v-if="check === 0" class="badge badge-good">Matches the recoverable figure</span>
        <template v-else>
          <span class="badge badge-bad">Check {{ check > 0 ? '+' : '' }}{{ fmt(check) }}</span>
          <span>
            The list totals {{ sar(totals.value) }}, {{ fmt(Math.abs(check)) }} {{ check < 0 ? 'less' : 'more' }} than the recoverable figure of
            {{ sar(s.recoverable) }} (total dead stock less write-off).
          </span>
        </template>
      </div>
    </div>
    <p v-if="isEmpty" class="mt-4 text-[13px] text-ink-3">Nothing entered for {{ fmtMonth(shown) }} yet.</p>
  </template>

  <Modal v-if="figures" :title="`Dead stock figures, ${fmtMonth(shown)}`" @close="figures = null">
    <form @submit.prevent="saveFigures">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-x-4">
        <label v-for="f in MONTH_FIELDS" :key="f" class="field">
          <span class="label">{{ FIELD_LABELS[f] }}</span>
          <input v-model="figures[f]" class="input text-right tabular-nums" :inputmode="INTEGER_FIELDS.includes(f) ? 'numeric' : 'decimal'" />
        </label>
      </div>
      <label class="field">
        <span class="label">Note</span>
        <input v-model="figures.note" class="input" maxlength="500" />
      </label>
      <p class="hint mb-4">Recoverable is worked out as total dead stock less write-off. Leave a figure blank if it is not known.</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="figures = null">Cancel</button>
        <button class="btn btn-accent" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="bucket" :title="bucket.id ? 'Edit expiry bucket' : 'Add expiry bucket'" @close="bucket = null">
    <form @submit.prevent="saveBucket">
      <ErrorBox :error="formError" />
      <label class="field"><span class="label">Bucket</span><input v-model="bucket.label" class="input" maxlength="60" placeholder="1–90 days" required /></label>
      <div class="grid grid-cols-3 gap-x-4">
        <label class="field"><span class="label">From (days)</span><input v-model="bucket.from_days" class="input text-right tabular-nums" inputmode="numeric" /></label>
        <label class="field"><span class="label">To (days)</span><input v-model="bucket.to_days" class="input text-right tabular-nums" inputmode="numeric" /></label>
        <label class="field"><span class="label">Value at risk</span><input v-model="bucket.value" class="input text-right tabular-nums" inputmode="decimal" /></label>
      </div>
      <p class="hint mb-4">Days to expiry. Expired stock runs up to day 0.</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="bucket = null">Cancel</button>
        <button class="btn btn-accent" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="line" :title="line.id ? 'Edit recovery line' : 'Add recovery line'" wide @close="line = null">
    <form @submit.prevent="saveLine">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-x-4">
        <label class="field">
          <span class="label">Group</span>
          <select v-model="line.grp" class="input"><option v-for="g in GROUPS" :key="g.key" :value="g.key">{{ g.label }}</option></select>
        </label>
        <label class="field"><span class="label">Item name</span><input v-model="line.item" class="input" maxlength="300" required /></label>
      </div>
      <label class="field"><span class="label">Recommended action</span><input v-model="line.action" class="input" maxlength="300" /></label>
      <div class="grid grid-cols-4 gap-x-4">
        <label class="field"><span class="label">Qty</span><input v-model="line.qty" class="input text-right tabular-nums" inputmode="decimal" required /></label>
        <label class="field"><span class="label">Unit price (SAR)</span><input v-model="line.unit_price" class="input text-right tabular-nums" inputmode="decimal" required /></label>
        <label class="field">
          <span class="label">Basis</span>
          <select v-model="line.basis" class="input"><option v-for="b in BASES" :key="b.key" :value="b.key">{{ b.label }}</option></select>
        </label>
        <label class="field">
          <span class="label">Status</span>
          <select v-model="line.status" class="input"><option v-for="st in STATUSES" :key="st.key" :value="st.key">{{ st.label }}</option></select>
        </label>
      </div>
      <label class="field"><span class="label">Note</span><input v-model="line.note" class="input" maxlength="500" /></label>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-[13px] text-ink-2">Recoverable value <span class="font-medium tabular-nums text-ink">{{ preview == null ? '—' : `SAR ${fmt(preview, 2)}` }}</span></p>
        <div class="flex gap-2">
          <button type="button" class="btn btn-quiet" @click="line = null">Cancel</button>
          <button class="btn btn-accent" :disabled="busy">Save</button>
        </div>
      </div>
    </form>
  </Modal>

  <Modal v-if="removing" :title="removing.kind === 'bucket' ? 'Delete expiry bucket' : 'Delete recovery line'" @close="removing = null">
    <ErrorBox :error="formError" />
    <p class="mb-5 text-sm">Delete <span class="font-medium">{{ removing.name }}</span> from {{ fmtMonth(shown) }}? The deletion is kept in the activity log.</p>
    <div class="flex justify-end gap-2">
      <button class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="remove">Delete</button>
    </div>
  </Modal>
</template>
