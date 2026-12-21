<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { Download } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import Modal from '@/components/Modal.vue';
import { openItem, useEngine } from './engine';
import { itemName } from './engine/labels';
import WfCard from './WfCard.vue';

// Artifact "Purchase requests" tab (renderPR): the requests the system raises now (autoPR) and the request flow.
const { engine, version } = useEngine();
const f = ref('');
const limit = ref(150);
const flowLimit = ref(150);
const qty = reactive<Record<string, number>>({});
const msg = ref('');
const err = ref('');
const busy = ref('');
const rejecting = ref<any>(null);
const reason = ref('');

const PF: Record<string, (x: any) => boolean> = {
  late: (x) => x.late,
  u30: (x) => x.cov < engine.value!.TH().cmin,
  foreign: (x) => x.si && x.si.t === 'foreign',
  local: (x) => x.si && x.si.t === 'local',
  uncl: (x) => !x.si || x.si.def,
};

const d = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const P0: any[] = E.autoPR();
  const th = E.TH();
  const filters = [
    ['', 'All'],
    ['late', 'Late'],
    ['u30', `Under ${th.cmin} days`],
    ['foreign', 'Foreign'],
    ['local', 'Local'],
    ['uncl', 'Unclassified'],
  ].map(([k, l]) => ({ k, l, n: k ? P0.filter(PF[k]).length : P0.length }));
  const P = f.value ? P0.filter(PF[f.value]) : P0;
  const rows = P.map((x) => {
    const a = x.a;
    const c = E.costOf(a.i);
    return {
      x,
      a,
      name: itemName(E, a.n),
      c,
      use: E.useT(a.fw > 0 ? a.fw : a.rate),
      sup: E.supOf(a.i),
      supType: x.si ? E.supTypeT(x.si.t) : '',
    };
  });
  const flow = E.wfView()
    .filter((r: any) => r.type === 'pr')
    .sort((x: any, y: any) => (y.at || '').localeCompare(x.at || ''));
  return {
    th,
    filters,
    rows,
    flow,
    role: E.ROLE as string,
    useLabel: E.useL('', 'forecast use') as string,
    ltDef: E.LT_DEF as number,
  };
});

const newPR = (E: any, x: any, q: number) => ({
  id: 'pr:' + x.a.i + ':' + Date.now(),
  type: 'pr',
  src: 'ai',
  i: x.a.i,
  qty: q,
  cov: x.cov,
  snap: E.SNAPD(),
  st: 'pr',
  hist: [['ai', 'رفع آلي من النظام', '', E.nowISO()]], // the artifact's own history entry, kept as it writes it
});

async function confirmPR(x: any) {
  const E = engine.value!;
  const q = +(qty[x.a.i] ?? x.qty) || x.qty;
  busy.value = x.a.i;
  err.value = '';
  try {
    const r = E.wfStep(newPR(E, x, q), 'confirmed — awaiting approval record', '', 'pr');
    const m = await E.wfSave(r);
    version.value++;
    msg.value = `Added to the flow — record the approval reference when issued — ${E.savedTxt(m)}`;
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = '';
  }
}

async function rejectPR() {
  const E = engine.value!;
  const x = rejecting.value;
  const note = reason.value.trim();
  if (!x || !note) return;
  busy.value = x.a.i;
  try {
    const r = E.wfStep(newPR(E, x, x.qty), 'rejected', note, 'rej');
    await E.wfSave(r);
    version.value++;
    rejecting.value = null;
    reason.value = '';
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = '';
  }
}

function download() {
  const E = engine.value!;
  const rows = d.value!.rows.map((r) => r.x);
  exportWorkbook(`auto_purchase_requests_${E.SNAPD()}`, 'Automatic purchase requests', [
    {
      name: 'Automatic PRs',
      rows,
      columns: [
        { header: 'Item Code', value: (x) => x.a.i },
        { header: 'Item', value: (x) => x.a.n, width: 40 },
        { header: 'Stock', value: (x) => x.a.st },
        {
          header: 'POs + transit',
          value: (x) => (x.a.trQ || 0) + (x.a.poQ || 0),
        },
        {
          header: 'Forecast daily',
          value: (x) => +(x.a.fw || x.a.rate || 0).toFixed(2),
        },
        { header: 'Cover days', value: (x) => +x.cov.toFixed(1) },
        { header: 'Suggested qty', value: (x) => x.qty },
        { header: 'Supplier', value: (x) => E.supOf(x.a.i), width: 30 },
        { header: 'Supplier type', value: (x) => (x.si ? x.si.t : '') },
        { header: 'Lead time days', value: (x) => (x.si ? x.si.lt : '') },
        { header: 'Safety days', value: (x) => (x.si ? x.si.sf : '') },
        { header: 'Order by', value: (x) => x.ob || '' },
        { header: 'Late', value: (x) => (x.late ? 'yes' : '') },
      ],
    },
  ]);
}
</script>

<template>
  <div v-if="d">
    <p class="mb-6 max-w-4xl text-[13px] text-ink-2">
      The system raises a purchase request automatically for any item whose stock plus open POs and in-transit covers less than {{ d.th.cmax }} days, for a quantity that lifts
      cover to {{ d.th.cmax }} days at the forecast rate. It raises none for slow or slowing items, items with no issue for 56 days, or under one unit a week, to avoid slow stock,
      and none for roasted coffee, which our own roastery makes. Flow: Procurement confirms or edits, the request is approved through the usual channel outside the app and its
      reference is recorded here, then the PR is raised in Oracle. The system sends nothing to Oracle.
    </p>
    <p v-if="msg" class="notice">{{ msg }}</p>
    <p v-if="err" class="error">{{ err }}</p>

    <section class="card mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h2 class="text-[17px] font-semibold">
          Raised by the system now
          <span class="font-normal text-ink-3 tabular-nums">({{ fmt(d.rows.length) }})</span>
        </h2>
        <button class="btn btn-quiet btn-sm" :disabled="!d.rows.length" @click="download"><Download :size="14" :stroke-width="1.5" class="text-ink-2" />Download Excel</button>
      </div>
      <div class="flex flex-wrap gap-1 px-5 pt-4">
        <button v-for="o in d.filters" :key="o.k" class="btn btn-sm" :class="f === o.k ? '' : 'btn-quiet'" :aria-pressed="f === o.k" @click="((f = o.k), (limit = 150))">
          {{ o.l }}
          <span class="tabular-nums" :class="f === o.k ? 'text-card/70' : 'text-ink-3'">{{ fmt(o.n) }}</span>
        </button>
      </div>
      <div class="mt-4 overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item</th>
              <th class="num">Stock</th>
              <th class="num">POs + in transit</th>
              <th class="num">{{ d.useLabel.trim() }}</th>
              <th class="num">Cover (d)</th>
              <th class="num">Suggested qty</th>
              <th>Supplier · lead time + safety</th>
              <th class="num">Order by</th>
              <th class="num">Value (SAR)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="{ x, a, name, c, use, sup, supType } in d.rows.slice(0, limit)" :key="a.i">
              <td class="min-w-[220px] py-2">
                <button class="text-left font-medium hover:text-good" @click="openItem(a.i)">
                  {{ name }}
                </button>
                <span v-if="a.ovr" class="badge ml-1">Manual consumption</span>
                <span class="code block">{{ a.i }}</span>
              </td>
              <td class="num">{{ fmt(a.st) }}</td>
              <td class="num">{{ fmt((a.trQ || 0) + (a.poQ || 0)) }}</td>
              <td class="num">{{ use }}</td>
              <td class="num font-medium">{{ fmt(x.cov, 1) }}</td>
              <td class="num">
                <input
                  :value="qty[a.i] ?? x.qty"
                  type="number"
                  class="input h-8 w-24 text-right tabular-nums"
                  :aria-label="`Quantity for ${a.i}`"
                  @input="qty[a.i] = +($event.target as HTMLInputElement).value"
                />
              </td>
              <td class="min-w-[200px] py-2 text-[13px]">
                <template v-if="x.si && !x.si.def">
                  <span class="badge" :class="x.si.t === 'foreign' ? 'badge-tan' : ''">{{ supType }}</span>
                  <span class="ml-1 tabular-nums">{{ x.si.lt ? `${fmt(x.si.lt)} + ${fmt(x.si.sf)} d` : '' }}</span>
                  <span v-if="!x.si.lt" class="ml-1 text-ink-3">no lead time</span>
                  <span class="block text-ink-3">{{ x.si.s }}</span>
                </template>
                <span v-else class="text-ink-3">{{ sup || 'unknown supplier' }}<br />{{ fmt(x.si ? x.si.lt : d.ltDef) }} days — default until the supplier is classified</span>
              </td>
              <td class="num whitespace-nowrap">
                <span v-if="x.ob && x.late" class="badge badge-bad">late — runs out before arrival</span>
                <template v-else>{{ x.ob || '—' }}</template>
              </td>
              <td class="num">{{ c ? fmt(x.qty * c) : '—' }}</td>
              <td>
                <div v-if="d.role === 'pr'" class="flex gap-2">
                  <button class="btn btn-sm" :disabled="busy === a.i" @click="confirmPR(x)">Confirm request</button>
                  <button class="btn btn-quiet btn-sm" :disabled="busy === a.i" @click="((rejecting = x), (reason = ''))">Reject</button>
                </div>
                <span v-else class="text-[13px] text-ink-3">Procurement</span>
              </td>
            </tr>
            <tr v-if="!d.rows.length">
              <td colspan="10" class="py-8 text-center text-ink-3">No items need a purchase request now.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="d.rows.length > limit" class="px-5 py-4">
        <button class="btn btn-quiet btn-sm" @click="limit += 150">Show more ({{ fmt(d.rows.length - limit) }} left)</button>
      </div>
      <div v-else class="h-2" />
    </section>

    <h2 class="mb-3 text-[17px] font-semibold">
      Request flow
      <span class="font-normal text-ink-3 tabular-nums">({{ fmt(d.flow.length) }})</span>
    </h2>
    <div class="flex flex-col gap-3">
      <WfCard v-for="r in d.flow.slice(0, flowLimit)" :key="r.id + (r.at || '')" :r="r" @saved="msg = $event" />
    </div>
    <p v-if="!d.flow.length" class="text-[13px] text-ink-3">No requests in the flow yet.</p>
    <button v-if="d.flow.length > flowLimit" class="btn btn-quiet btn-sm mt-4" @click="flowLimit += 150">Show more ({{ fmt(d.flow.length - flowLimit) }} left)</button>

    <Modal v-if="rejecting" title="Reject purchase request" @close="rejecting = null">
      <p class="mb-4 text-[13px] text-ink-2">
        {{ itemName(engine, rejecting.a.n) }}
        <span class="code">{{ rejecting.a.i }}</span>
      </p>
      <div class="field">
        <label class="label" for="pr-rej">Reason for rejecting this purchase request</label>
        <input id="pr-rej" v-model="reason" class="input" @keydown.enter="rejectPR" />
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-quiet" @click="rejecting = null">Cancel</button>
        <button class="btn" :disabled="!reason.trim() || !!busy" @click="rejectPR">Reject</button>
      </div>
    </Modal>
  </div>
</template>
