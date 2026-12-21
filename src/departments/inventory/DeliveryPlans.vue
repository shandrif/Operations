<script setup lang="ts">
import { computed, ref } from 'vue';
import { Search, X } from 'lucide-vue-next';
import { fmt } from '@/format';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';
import Modal from '@/components/Modal.vue';
import WfCard from './WfCard.vue';

// Artifact "Delivery plans" tab (renderPlans + planEditor): Procurement's delivery plans, the system's analysis and
// recommendation for each, the Warehouses approval flow, and editing a plan (which sends it back to Warehouses).
const { engine, version } = useEngine();
const st = ref('');
const an = ref('');
const wk = ref('');
const q = ref('');
const open = ref<string | null>(null);
const edit = ref<string | null>(null);
const draft = ref<[number, string][]>([]);
const limit = ref(150);
const msg = ref('');
const err = ref('');
const busy = ref(false);

const AN = ['so', 'ov', 'ok', 'na'] as const;
const AN_BADGE: Record<string, string> = {
  so: 'badge-bad',
  ov: 'badge-tan',
  ok: 'badge-good',
  na: '',
};
const AN_BAR: Record<string, string> = {
  so: 'bg-bad',
  ov: 'bg-tan',
  ok: 'bg-good',
  na: 'bg-ink-3/40',
};
const ST_ORDER: Record<string, number> = {
  wh: 0,
  pr: 1,
  ok: 2,
  done: 3,
  rej: 4,
};
const AN_ORDER: Record<string, number> = { so: 0, ov: 1, na: 2, ok: 3 };
const WK = ['late', ...[...Array(16).keys()].map(String), 'later'];

const d = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const S: string = E.SNAPD();
  const all: any[] = E.planRows().filter((x: any) => E.wfIn(x.r));
  const wkOf = (dt: string) => {
    if (!dt) return null;
    const k = Math.floor(E.days(S, dt) / 7);
    return k < 0 ? 'late' : k > 15 ? 'later' : String(k);
  };
  const qq = q.value.trim().toLowerCase();
  const R = all
    .filter(
      (x) =>
        (!st.value || x.r.st === st.value) &&
        (!an.value || x.an === an.value) &&
        (!wk.value || x.parts.some((p: any) => wkOf(p[1]) === wk.value)) &&
        (!qq || [x.r.i, x.r.po, x.a ? E.nmTxt(x.a) : '', E.whn(x.r.w)].join(' ').toLowerCase().includes(qq)),
    )
    .sort((x, y) => (ST_ORDER[x.r.st] ?? 5) - (ST_ORDER[y.r.st] ?? 5) || AN_ORDER[x.an] - AN_ORDER[y.an] || x.first.localeCompare(y.first));
  const cntSt = (k: string) => all.filter((x) => x.r.st === k).length;
  const cntAn = (k: string) => all.filter((x) => x.an === k && x.r.st !== 'rej' && x.r.st !== 'done').length;
  const kpis = [
    { t: 'st', v: 'wh', l: 'Awaiting Warehouses', n: cntSt('wh'), warn: true },
    { t: 'an', v: 'so', l: 'Stockout warning', n: cntAn('so'), warn: true },
    { t: 'an', v: 'ov', l: 'Overstock warning', n: cntAn('ov'), warn: false },
    { t: 'an', v: 'ok', l: 'Healthy', n: cntAn('ok'), warn: false },
    { t: 'st', v: 'ok', l: 'Approved', n: cntSt('ok'), warn: false },
    { t: 'st', v: 'pr', l: 'Returned', n: cntSt('pr'), warn: false },
  ];
  // "Item status in the plans": plans by workflow status and analysis (the artifact's stacked bar, as a small grid).
  const matrix = [
    ['wh', 'Awaiting'],
    ['pr', 'Returned'],
    ['ok', 'Approved'],
  ].map(([s, l]) => ({
    s,
    l,
    n: AN.map((k) => all.filter((x) => x.r.st === s && x.an === k).length),
  }));
  // "Upcoming deliveries by week": deliveries of live plans per week, coloured by analysis.
  const live = all.filter((x) => x.r.st !== 'rej' && x.r.st !== 'done');
  const weeks = WK.map((w) => {
    const n = AN.map((k) => live.filter((x) => x.an === k).reduce((s: number, x) => s + x.parts.filter((p: any) => wkOf(p[1]) === w).length, 0));
    return {
      w,
      n,
      tot: n.reduce((a, b) => a + b, 0),
      label: w === 'late' ? 'Past' : w === 'later' ? 'Later' : (E.addD(S, +w * 7) as string).slice(5),
      title: w === 'late' ? 'Past' : w === 'later' ? 'Later' : 'Week of ' + E.addD(S, +w * 7),
    };
  });
  const maxW = Math.max(1, ...weeks.map((w) => w.tot));
  const rows = R.map((x) => {
    const r = x.r;
    const a = x.a;
    const same = !!x.rec.length && x.rec.length === x.parts.length && x.rec.every((p: any, k: number) => x.parts[k] && Math.abs(E.days(p[1], x.parts[k][1])) <= 7);
    return {
      x,
      r,
      a,
      same,
      name: a ? itemName(E, a.n) : E.itemName(r.i, r),
      cov: a ? E.covT(a.cov) : '',
      lim: a ? `${E.thSo(a.i)}–${E.thOv(a.i)}` : '',
      wh: E.whn(r.w),
      parts: x.parts.map((p: any) => ({
        q: +p[0] || 0,
        d: p[1],
        was: p[2],
        past: E.lateD(p[1]) > 0,
      })),
      anLabel: en(E.PLN[x.an]),
      peak: x.ai ? (isFinite(x.ai.peak) ? fmt(x.ai.peak, 0) : '∞') : null,
      rec: x.rec.map((p: any) => ({ q: p[0], d: p[1], now: p[1] <= S })),
      status: E.WFST[r.st] ? en(E.WFST[r.st]) : r.st,
    };
  });
  return {
    all,
    rows,
    kpis,
    matrix,
    weeks,
    maxW,
    S,
    canEdit: E.can('plan_send') as boolean,
    anLabels: Object.fromEntries(AN.map((k) => [k, en(E.PLN[k])])) as Record<string, string>,
  };
});

// planEditor: analysis of the draft as it is edited.
const ed = computed(() => {
  version.value;
  const E = engine.value;
  if (!E || !edit.value || !d.value) return null;
  const x = d.value.all.find((z) => z.r.id === edit.value);
  if (!x) return null;
  const D = draft.value;
  const ai = x.a
    ? E.planAI(
        x.a,
        D.filter((p) => p[1]),
        x.r.w,
        x.r.po,
      )
    : null;
  return {
    x,
    ai,
    st: ai ? (ai.st as string) : 'na',
    tot: D.reduce((s, p) => s + (+p[0] || 0), 0),
    name: x.a ? (E.nmTxt(x.a) as string) : (x.r.i as string),
  };
});

const openRow = computed(() => (open.value && d.value ? (d.value.rows.find((r) => r.r.id === open.value) ?? null) : null));
const filtered = computed(() => !!(st.value || an.value || wk.value));
function toggle(t: string, v: string) {
  const r = t === 'st' ? st : an;
  r.value = r.value === v ? '' : v;
  limit.value = 150;
}
function clear() {
  st.value = an.value = wk.value = '';
}
function toggleOpen(id: string) {
  open.value = open.value === id ? null : id;
  edit.value = null;
}
function startEdit(id: string) {
  edit.value = edit.value === id ? null : id;
  open.value = null;
  err.value = '';
  draft.value = JSON.parse(JSON.stringify(engine.value!.store.wf[id].parts || []));
}

// planSaveParts: the artifact's own save (sorts, rolls past dates, logs the step, sends back to Warehouses).
async function save(r: any, parts: any[], act: string) {
  busy.value = true;
  err.value = '';
  try {
    await engine.value!.planSaveParts(r, parts, act);
    edit.value = null;
    version.value++;
    msg.value = 'Plan saved and sent to Warehouses';
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function saveDraft() {
  const P = draft.value.filter((p) => p[1] && (+p[0] || 0) > 0);
  if (!P.length) return void (err.value = 'Enter at least one delivery with a quantity and date.');
  save(ed.value!.x.r, P, 'edited the plan');
}
const addDelivery = () => draft.value.push([0, engine.value!.addD(d.value!.S, 30)]);
const fillRec = (rec: any[]) => (draft.value = JSON.parse(JSON.stringify(rec)));
</script>

<template>
  <div v-if="d">
    <p class="mb-6 max-w-4xl text-[13px] text-ink-2">
      Procurement uploads or edits the plan here; the system analyses each plan (overstock / stockout) and recommends the timing and quantity of each delivery from the item limits;
      then Warehouses approve. Any edit sends the plan back to Warehouses.
    </p>
    <p v-if="msg" class="notice">{{ msg }}</p>
    <p v-if="err" class="error">{{ err }}</p>

    <div class="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <button
        v-for="k in d.kpis"
        :key="k.t + k.v"
        class="card card-pad text-left transition-colors hover:bg-raised"
        :class="(k.t === 'st' ? st : an) === k.v ? 'border-ink' : ''"
        :aria-pressed="(k.t === 'st' ? st : an) === k.v"
        @click="toggle(k.t, k.v)"
      >
        <span class="block text-[13px] text-ink-2">{{ k.l }}</span>
        <span class="mt-2 block text-[26px] leading-none font-medium tabular-nums" :class="k.warn && k.n ? 'text-bad' : ''">{{ fmt(k.n) }}</span>
      </button>
    </div>

    <div class="mb-6 grid gap-4 xl:grid-cols-2">
      <section class="card card-pad min-w-0">
        <h2 class="text-[17px] font-semibold">Item status in the plans</h2>
        <p class="mb-3 text-[13px] text-ink-3">Click a number to filter</p>
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th></th>
                <th v-for="k in AN" :key="k" class="num">
                  {{ d.anLabels[k] }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in d.matrix" :key="m.s">
                <td class="text-ink-2">{{ m.l }}</td>
                <td v-for="(n, j) in m.n" :key="j" class="num">
                  <button
                    class="rounded px-1 tabular-nums hover:bg-raised"
                    :class="st === m.s && an === AN[j] ? 'font-semibold underline' : n ? '' : 'text-ink-3'"
                    @click="((st = m.s), (an = AN[j]))"
                  >
                    {{ fmt(n) }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="card card-pad min-w-0">
        <h2 class="text-[17px] font-semibold">Upcoming deliveries by week</h2>
        <p class="mb-3 flex flex-wrap gap-x-3 text-[13px] text-ink-3">
          <span v-for="k in AN" :key="k" class="inline-flex items-center gap-1"><span class="inline-block h-2 w-2 rounded-sm" :class="AN_BAR[k]" />{{ d.anLabels[k] }}</span>
          <span>· click a week</span>
        </p>
        <div class="overflow-x-auto">
          <div class="flex h-40 min-w-[520px] items-end gap-1">
            <button
              v-for="w in d.weeks"
              :key="w.w"
              class="flex h-full flex-1 flex-col items-stretch justify-end"
              :title="`${w.title}: ${w.tot} deliveries`"
              :aria-pressed="wk === w.w"
              @click="wk = wk === w.w ? '' : w.w"
            >
              <span class="mb-1 text-center text-[11px] text-ink-3 tabular-nums">{{ w.tot || '' }}</span>
              <span class="flex flex-col-reverse overflow-hidden rounded-sm" :class="wk && wk !== w.w ? 'opacity-40' : ''">
                <span v-for="(n, j) in w.n" :key="j" :class="AN_BAR[AN[j]]" :style="{ height: (n / d.maxW) * 110 + 'px' }" />
              </span>
              <span class="mt-1 text-center text-[10px] whitespace-nowrap tabular-nums" :class="wk === w.w ? 'font-semibold text-ink' : 'text-ink-3'">{{ w.label }}</span>
            </button>
          </div>
        </div>
      </section>
    </div>

    <section class="card">
      <div class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h2 class="text-[17px] font-semibold">
          Plans
          <span class="font-normal text-ink-3 tabular-nums">({{ fmt(d.rows.length) }})</span>
          <button v-if="filtered" class="ml-2 inline-flex items-center gap-1 text-[13px] font-normal text-good hover:text-ink" @click="clear">
            <X :size="14" :stroke-width="1.5" />Clear filters
          </button>
        </h2>
        <div class="relative w-full sm:w-64">
          <Search :size="16" :stroke-width="1.5" class="absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
          <input v-model="q" class="input h-9 pl-9" placeholder="Item, PO, warehouse…" aria-label="Search plans" @input="limit = 150" />
        </div>
      </div>
      <div class="mt-4 overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Warehouse / PO</th>
              <th>Plan (qty → date)</th>
              <th>Analysis</th>
              <th>Recommendation (item limits)</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <template v-for="row in d.rows.slice(0, limit)" :key="row.r.id">
              <tr>
                <td class="min-w-[220px] py-2">
                  <button v-if="row.a" class="text-left font-medium hover:text-good" @click="openItem(row.r.i)">
                    {{ row.name }}
                  </button>
                  <span v-else class="font-medium">{{ row.name }}</span>
                  <span class="code block">{{ row.r.i }}</span>
                  <span v-if="row.a" class="block text-xs text-ink-3">lasts {{ row.cov }} d · limits {{ row.lim }}</span>
                </td>
                <td class="py-2 whitespace-nowrap">
                  {{ row.wh }}<span class="code block">{{ row.r.po || '' }}</span>
                </td>
                <td class="py-2 text-[13px] whitespace-nowrap tabular-nums">
                  <span v-for="(p, k) in row.parts" :key="k" class="block">
                    {{ fmt(p.q) }} → {{ p.d }}
                    <span v-if="p.was" class="badge" title="The original date had passed, so it moved to the end of the current month">was {{ p.was }}</span>
                    <span v-if="p.past" class="badge badge-bad">past</span>
                  </span>
                  <template v-if="!row.parts.length">—</template>
                </td>
                <td class="py-2">
                  <span class="badge" :class="AN_BADGE[row.x.an]">{{ row.anLabel }}</span>
                  <span v-if="row.peak != null" class="block text-xs text-ink-3 tabular-nums">peak cover {{ row.peak }} d</span>
                </td>
                <td class="py-2 text-[13px] whitespace-nowrap tabular-nums">
                  <span v-if="!row.rec.length">—</span>
                  <span v-else-if="row.same" class="badge">plan matches</span>
                  <template v-else>
                    <span v-for="(p, k) in row.rec" :key="k" class="block"
                      >{{ fmt(p.q) }} → <span class="font-medium" :class="p.now ? 'text-bad' : ''">{{ p.now ? 'now' : p.d }}</span></span
                    >
                  </template>
                </td>
                <td class="py-2 text-[13px]">{{ row.status }}</td>
                <td class="py-2 text-[13px]">
                  <div class="flex flex-col items-start gap-1 whitespace-nowrap">
                    <button class="text-good hover:text-ink" @click="toggleOpen(row.r.id)">Details & approval</button>
                    <template v-if="d.canEdit && row.r.st !== 'done' && row.r.st !== 'rej'">
                      <button class="text-good hover:text-ink" @click="startEdit(row.r.id)">Edit</button>
                      <button
                        v-if="row.rec.length && !row.same && row.a"
                        class="text-good hover:text-ink"
                        :disabled="busy"
                        @click="save(row.r, row.x.rec, 'applied the system recommendation')"
                      >
                        Apply recommendation
                      </button>
                    </template>
                  </div>
                </td>
              </tr>
            </template>
            <tr v-if="!d.rows.length">
              <td colspan="7" class="py-8 text-center text-ink-3">No matching plans. Procurement uploads them in Settings (delivery plan) or from the item card.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="d.rows.length > limit" class="px-5 py-4">
        <button class="btn btn-quiet btn-sm" @click="limit += 150">Show more ({{ fmt(d.rows.length - limit) }} left)</button>
      </div>
      <div v-else class="h-2" />
    </section>
    <Modal v-if="openRow" :title="`Delivery plan — ${openRow.name}`" wide @close="open = null">
      <WfCard :key="openRow.r.id + (openRow.r.at || '')" :r="openRow.r" class="border-0 p-0 shadow-none" @saved="((msg = $event), (open = null))" />
    </Modal>
    <Modal v-if="ed" title="Edit plan" wide @close="edit = null">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="font-medium">
          {{ ed.name }} <span class="code">{{ ed.x.r.po || '' }}</span>
        </p>
        <span class="badge" :class="AN_BADGE[ed.st]">{{ d.anLabels[ed.st] }}</span>
      </div>
      <div class="mt-3 overflow-x-auto">
        <table class="table max-w-lg">
          <thead>
            <tr>
              <th>#</th>
              <th class="num">Quantity</th>
              <th>Delivery date</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, k) in draft" :key="k">
              <td class="text-ink-3 tabular-nums">{{ k + 1 }}</td>
              <td class="num">
                <input
                  :value="+p[0] || 0"
                  type="number"
                  min="0"
                  step="any"
                  class="input h-8 w-28 text-right tabular-nums"
                  :aria-label="`Quantity ${k + 1}`"
                  @change="p[0] = +($event.target as HTMLInputElement).value || 0"
                />
              </td>
              <td>
                <input :value="p[1] || ''" type="date" class="input h-8 w-40" :aria-label="`Delivery date ${k + 1}`" @change="p[1] = ($event.target as HTMLInputElement).value" />
              </td>
              <td>
                <button class="text-[13px] text-bad hover:text-ink" @click="draft.splice(k, 1)">Remove</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-[13px] text-ink-2">
        Total: <span class="font-medium tabular-nums">{{ fmt(ed.tot) }}</span>
        {{ ed.x.a?.u || '' }}
        <template v-if="ed.x.r.qty"> · original plan qty: {{ fmt(ed.x.r.qty) }}</template>
        <template v-if="ed.ai"> · {{ ed.ai.msg }}</template>
      </p>
      <p v-if="err" class="error mt-3">{{ err }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button class="btn btn-quiet btn-sm" @click="addDelivery">Add delivery</button>
        <button v-if="ed.x.rec.length" class="btn btn-quiet btn-sm" @click="fillRec(ed.x.rec)">Fill with recommendation</button>
        <span class="flex-1" />
        <button class="btn btn-quiet btn-sm" @click="edit = null">Cancel</button>
        <button class="btn btn-sm" :disabled="busy" @click="saveDraft">Save and send to Warehouses</button>
      </div>
    </Modal>
  </div>
</template>
