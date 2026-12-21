<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Download, Search } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook, type ExportSheet } from '@/excel';
import Modal from '@/components/Modal.vue';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';
import WfCard from './WfCard.vue';

// Artifact "Decisions & approvals" tab (renderDecs): summary cards, then three sub-tabs: the decision & approval log
// (renderAppr), idle items awaiting a decision (renderHold) and the discontinuations report (renderDiscR).
const { engine, version } = useEngine();
const route = useRoute();
const router = useRouter();
const tab = ref<string>(['appr', 'hold', 'discr'].includes(route.query.tab as string) ? (route.query.tab as string) : ((engine.value as any)?.DCV.tab ?? 'appr'));
const TABS = [
  ['appr', 'Decision & approval log'],
  ['hold', 'Pending decision — idle items'],
  ['discr', 'Discontinuations — report'],
];
const msg = ref('');
const err = ref('');
const busy = ref(false);
const setTab = (k: string) => {
  tab.value = k;
  msg.value = err.value = '';
  router.replace({ query: { ...route.query, tab: k } });
};

// A sheet from a header row and array rows (the artifact's xlsxSave shape).
const sheet = (name: string, head: string[], rows: any[][]): ExportSheet<any[]> => ({
  name,
  rows,
  columns: head.map((h, k) => ({ header: h, value: (r: any[]) => r[k] ?? '' })),
});

// ---------- summary cards ----------
const top = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const W = E.wfView();
  const DR: any[] = E.discReport();
  return [
    {
      k: 'appr',
      l: 'Decisions awaiting your team',
      n: E.myQueue().length,
      s: 'record the approval reference',
      g: 'appr',
      warn: true,
    },
    {
      k: 'pr',
      l: 'PRs awaiting Procurement',
      n: E.autoPR().length,
      s: 'automatic — suggested qty',
      g: 'go:pr',
    },
    {
      k: 'prok',
      l: 'Approved — awaiting the Oracle PR no.',
      n: W.filter((r: any) => r.type === 'pr' && r.st === 'ok').length,
      s: '',
      g: 'go:pr',
    },
    {
      k: 'plan',
      l: 'Delivery plans awaiting Warehouses',
      n: W.filter((r: any) => r.type === 'plan' && r.st === 'wh').length,
      s: '',
      g: 'go:plans',
      warn: true,
    },
    {
      k: 'hold',
      l: 'Items awaiting a decision (idle)',
      n: E.HOLDL.length ? E.holdItems().length : 0,
      s: 'keep · discontinue · act',
      g: 'hold',
    },
    {
      k: 'disc',
      l: 'Discontinuations needing action',
      n: DR.filter((x) => x.act !== 'closed').length,
      s: `${DR.filter((x) => x.st > 0).length} with stock · ${DR.filter((x) => x.po > 0).length} with open PO`,
      g: 'discr',
    },
    {
      k: 'pocl',
      l: 'POs closed here, still open in Oracle',
      n: new Set(E.POCL.map((x: any) => x.po)).size,
      s: '',
      g: 'go:settings',
    },
  ];
});
function goCard(g: string) {
  if (g.startsWith('go:')) router.push('/d/inventory/' + g.slice(3));
  else setTab(g);
}

// ---------- approvals (renderAppr) ----------
const apType = ref('');
const apSt = ref('');
const logLimit = ref(80);
const mineLimit = ref(30);
const appr = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const W0: any[] = E.wfView().sort((x: any, y: any) => (y.at || '').localeCompare(x.at || ''));
  const mine: any[] = E.myQueue();
  const other = W0.filter((r) => !mine.includes(r) && (!apType.value || r.type === apType.value) && (!apSt.value || r.st === apSt.value));
  return {
    W0,
    mine,
    other,
    view: E.ROLE === 'view',
    counts: [
      ['ok', 'Approved'],
      ['done', 'Executed in Oracle'],
      ['rej', 'Rejected'],
    ].map(([k, l]) => ({ k, l, n: W0.filter((r) => r.st === k).length })),
    types: Object.keys(E.WFT).map((k) => ({ k, l: en(E.WFT[k]) })),
    sts: ['pr', 'wh', 'ok', 'done', 'rej'].map((k) => ({
      k,
      l: en(E.WFST[k]),
    })),
  };
});
function downloadLog() {
  const E = engine.value!;
  const rows = appr
    .value!.W0.filter((r) => (!apType.value || r.type === apType.value) && (!apSt.value || r.st === apSt.value))
    .map((r) => [
      en(E.WFT[r.type]),
      r.i,
      E.itemName(r.i, r),
      r.qty || '',
      en(E.WFST[r.st]),
      r.ref || '',
      r.prno || '',
      (r.at || '').slice(0, 16).replace('T', ' '),
      (r.hist || []).map((h: any) => (E.rname(h[0]) || h[0]) + ': ' + h[1] + (h[2] ? ' — ' + h[2] : '')).join(' | '),
    ]);
  exportWorkbook(`decision_log_${E.SNAPD()}`, 'Decision log', [
    sheet('Decision log', ['Type', 'Code', 'Item', 'Qty', 'Status', 'Approval ref', 'PR no.', 'Updated', 'History'], rows),
  ]);
}

// ---------- idle items awaiting a decision (renderHold) ----------
const hq = ref('');
const hf = ref('');
const holdLimit = ref(150);
const hold = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const H: any[] = E.holdItems();
  const q = hq.value.trim().toLowerCase();
  const R = H.filter(
    (o) =>
      (!q || o.n.toLowerCase().includes(q) || o.i.toLowerCase().includes(q)) &&
      (!hf.value || (hf.value === 'st' ? o.st > 0 : hf.value === 'po' ? o.po > 0 : hf.value === 'zero' ? o.st <= 0 : true)),
  );
  const S = E.SNAPD();
  const openAct = new Set(
    E.wfAll()
      .filter((r: any) => r.type === 'act' && !['done', 'rej'].includes(r.st))
      .map((r: any) => r.i),
  );
  return {
    H,
    R: R.map((o) => {
      const c = E.costOf(o.i);
      return {
        o,
        c,
        whs: [...o.whs].map(E.whn).join(', '),
        pol: [...o.pol].join(', '),
        openAct: openAct.has(o.i),
      };
    }),
    hasC: !!E.store.cost,
    days: E.HOLD_DAYS as number,
    kpis: [
      { k: '', l: 'Awaiting a decision', n: H.length },
      { k: 'st', l: 'With stock', n: H.filter((o) => o.st > 0).length },
      { k: 'zero', l: 'No stock', n: H.filter((o) => o.st <= 0).length },
      {
        k: 'po',
        l: 'With open POs',
        n: H.filter((o) => o.po > 0).length,
        warn: true,
      },
    ],
    keep: Object.entries(E.store.keep || {}).filter(([, v]: any) => !v.until || v.until >= S) as [string, any][],
  };
});
function downloadHold() {
  const E = engine.value!;
  const rows = hold.value!.R.map(({ o, c }) => [
    o.i,
    o.n,
    o.u,
    o.cat,
    o.idle >= 999 ? '' : o.idle,
    o.li || '',
    o.lr || '',
    o.lt || '',
    o.st,
    o.nu,
    c ? Math.round(o.st * c) : '',
    o.po,
    [...o.pol].join(', '),
    [...o.whs].map(E.whn).join(', '),
  ]);
  exportWorkbook(`pending_decision_${E.SNAPD()}`, 'Pending decision', [
    sheet(
      'Pending decision',
      [
        'Code',
        'Item',
        'Unit',
        'Category',
        'Idle days',
        'Last issue',
        'Last receipt',
        'Last other movement',
        'Usable stock',
        'Non-usable',
        'Value',
        'Open PO qty',
        'PO numbers',
        'Warehouses',
      ],
      rows,
    ),
  ]);
}

// One question at a time, as the artifact's uiAsk: a required reason, then the action.
const ask = ref<{
  title: string;
  label: string;
  item: string;
  run: (text: string) => Promise<void>;
} | null>(null);
const answer = ref('');
function askFor(title: string, label: string, item: string, run: (text: string) => Promise<void>) {
  answer.value = '';
  err.value = '';
  ask.value = { title, label, item, run };
}
async function submitAsk() {
  const a = ask.value;
  const t = answer.value.trim();
  if (!a || !t) return;
  busy.value = true;
  try {
    await a.run(t);
    ask.value = null;
  } catch (e) {
    err.value = (e as Error).message;
    ask.value = null;
  } finally {
    busy.value = false;
  }
}

// saveKeep: cfg/keep with the whole map, then recompute.
async function saveKeep() {
  const E = engine.value!;
  const m = await E.put('cfg/keep', { m: E.store.keep });
  if (m !== 'denied') E.refresh();
  version.value++;
  return m;
}
function keep(o: any, days: number) {
  askFor(days ? 'Keep active 30 days' : 'Keep permanently', 'Reason for keeping the item active', o.i, async (r) => {
    const E = engine.value!;
    E.store.keep = Object.assign({}, E.store.keep, {
      [o.i]: {
        n: o.n,
        until: days ? E.addD(E.SNAPD(), days) : '',
        r,
        by: E.ROLE || '',
        at: E.nowISO(),
      },
    });
    const m = await saveKeep();
    msg.value = 'Item returned to the project — ' + E.savedTxt(m);
  });
}
async function unkeep(i: string) {
  const E = engine.value!;
  busy.value = true;
  try {
    E.store.keep = Object.assign({}, E.store.keep);
    delete E.store.keep[i];
    await saveKeep();
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function discontinue(o: any) {
  askFor('Discontinue item', 'Reason for discontinuing', o.i, async (r) => {
    const E = engine.value!;
    const m = await E.setDisc([o.i], r);
    version.value++;
    if (m !== 'denied') msg.value = 'Moved to discontinued — ' + E.savedTxt(m);
  });
}
function stockAction(o: any) {
  const E = engine.value!;
  if (E.wfAll().some((r: any) => r.type === 'act' && r.i === o.i && !['done', 'rej'].includes(r.st))) {
    err.value = 'An open stock-action decision already exists for this item in the decision log.';
    return;
  }
  askFor('Stock action', 'Proposed action (dispose / return / clear / transfer) and reason', o.i, async (act) => {
    const r = {
      id: 'act:' + o.i + ':' + Date.now(),
      type: 'act',
      src: 'hold',
      i: o.i,
      n: o.n,
      actName: act,
      qty: o.st,
      st: 'wh',
      hist: [[E.ROLE || 'wh', 'proposed from the pending list: ' + act, '', E.nowISO()]],
      at: E.nowISO(),
    };
    const m = await E.wfSave(r);
    version.value++;
    if (m !== 'denied') msg.value = 'Added to the decision log — record the approval reference when issued.';
  });
}

// ---------- discontinuations report (renderDiscR) ----------
const drf = ref('need');
const pf = ref('wait');
const M = (x: number | null) => (x == null ? '—' : Math.abs(x) >= 1e6 ? fmt(x / 1e6, 2) + ' M' : Math.abs(x) >= 1e3 ? fmt(x / 1e3, 0) + ' k' : fmt(Math.round(x)));
const DRF: Record<string, (x: any) => boolean> = {
  need: (x) => x.act !== 'closed',
  st: (x) => x.st > 0,
  po: (x) => x.po > 0,
  closed: (x) => x.act === 'closed',
  all: () => true,
};
const ACT_BADGE: Record<string, string> = {
  't-b': 'badge-bad',
  't-near': 'badge-tan',
  't-o': 'badge-tan',
  't-n': '',
  't-a': 'badge-good',
};
const disc = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const R: any[] = E.discReport();
  const need = R.filter((x) => x.act !== 'closed');
  const withSt = R.filter((x) => x.st > 0);
  const withPo = R.filter((x) => x.po > 0);
  const sv = withSt.reduce((t, x) => t + (x.stV || 0), 0);
  const pv = withPo.reduce((t, x) => t + (x.poV || 0), 0);
  const nc = R.filter((x) => (x.st > 0 || x.po > 0) && !x.c).length;
  const byR: Record<string, { n: number; act: number; v: number }> = {};
  R.forEach((x) => {
    const o = (byR[x.r || 'no reason'] ??= { n: 0, act: 0, v: 0 });
    o.n++;
    if (x.act !== 'closed') o.act++;
    o.v += (x.stV || 0) + (x.poV || 0);
  });
  const hasCost = !!E.store.cost;
  const units = fmt(Math.round(withSt.reduce((t, x) => t + x.st, 0))) + ' units';
  const kpis = [
    {
      f: 'all',
      l: 'Discontinuation decisions',
      v: fmt(R.length),
      s: 'discontinued items',
      warn: false,
    },
    {
      f: 'need',
      l: 'Need a decision / action',
      v: fmt(need.length),
      s: 'with stock or an open PO',
      warn: need.length > 0,
    },
    {
      f: 'st',
      l: 'Still holding stock',
      v: fmt(withSt.length),
      s: hasCost ? M(sv) + ' SAR · ' + units : units,
      warn: withSt.length > 0,
    },
    {
      f: 'po',
      l: 'With open POs',
      v: fmt(withPo.length),
      s: (hasCost ? M(pv) + ' SAR · ' : '') + fmt(withPo.reduce((t, x) => t + x.P.length, 0)) + ' PO lines',
      warn: withPo.length > 0,
    },
    {
      f: 'closed',
      l: 'Closed',
      v: fmt(R.length - need.length),
      s: 'no stock, no POs',
      warn: false,
    },
  ];
  const actions = Object.entries(E.DRACT as Record<string, any>)
    .map(([k, l]) => {
      const X = R.filter((x) => x.act === k);
      return {
        k,
        l: en(l),
        cls: ACT_BADGE[l[2]] ?? '',
        n: X.length,
        pct: R.length ? (X.length / R.length) * 100 : 0,
        v: X.reduce((t, x) => t + (x.stV || 0) + (x.poV || 0), 0),
      };
    })
    .filter((a) => a.n);
  // Stopped purchase orders (poStop)
  const PS: any[] = E.poStop(R);
  const H = !!(E.store.up && E.store.up.po && E.store.up.po.hist);
  const inG = (g: string) => (p: any) => (E.POGRP[g] || []).includes(p.s);
  const PF: Record<string, (p: any) => boolean> = {
    wait: inG('wait'),
    rec: inG('rec'),
    stop: inG('stop'),
    rcv: inG('rcv'),
    all: () => true,
  };
  const PL = PS.filter(PF[pf.value] || PF.wait);
  const ag = (f: (p: any) => boolean) => {
    const X = PS.filter(f);
    return {
      lines: X.length,
      v: X.reduce((t, p) => t + (p.v || 0), 0),
      items: new Set(X.map((p) => p.i)).size,
    };
  };
  const cS = (k: string) => PS.filter((p) => p.s === k).length;
  const pkpis = [
    {
      f: 'wait',
      l: 'Awaiting a decision',
      sub: H ? `${fmt(cS('need'))} open, not cancelled · ${fmt(cS('pend'))} not approved` : '',
      a: ag(PF.wait),
      warn: true,
    },
    { f: 'rec', l: en(E.POST.rec), sub: '', a: ag(PF.rec), warn: true },
    {
      f: 'stop',
      l: 'Cancelled / stopped',
      sub: H ? `${fmt(cS('can'))} cancelled · ${fmt(cS('short'))} closed short` : '',
      a: ag(PF.stop),
      warn: false,
    },
    ...(H
      ? [
          {
            f: 'rcv',
            l: en(E.POST.rcv),
            sub: 'For reference — received before or after the decision',
            a: ag(PF.rcv),
            warn: false,
          },
        ]
      : []),
  ];
  const pseg = [['wait', 'Awaiting'], ['rec', 'Recorded, open'], ['stop', 'Cancelled / stopped'], ...(H ? [['rcv', 'Received']] : []), ['all', 'All']];
  return {
    R,
    need,
    withSt,
    withPo,
    sv,
    pv,
    nc,
    hasCost,
    kpis,
    actions,
    byR: Object.entries(byR).sort((a, b) => b[1].v - a[1].v || b[1].n - a[1].n),
    L: R.filter(DRF[drf.value] || DRF.need).map((x) => ({
      ...x,
      act: en(E.DRACT[x.act]),
      actCls: ACT_BADGE[E.DRACT[x.act][2]] ?? '',
      W: x.W.map((w: any) => ({ w: E.whn(w[0]), q: w[1], u: w[2] || x.u })),
      P: x.P.map((p: any) => ({ ...p, wn: E.whn(p.w) })),
    })),
    PS,
    H,
    PL: PL.map((p) => ({
      ...p,
      st: en(E.POST[p.s]),
      cls: ACT_BADGE[E.POST[p.s][2]] ?? '',
      wn: E.whn(p.w),
    })),
    pkpis,
    pseg,
    nv: PS.filter((p) => (PF.wait(p) || PF.rec(p)) && p.v == null).length,
    aft: PS.filter((p) => p.after && p.s !== 'can').length,
    upDate: (E.store.up && E.store.up.po && E.store.up.po.date) || E.SNAPD(),
    whf: E.WHF ? E.whn(E.WHF) : '',
  };
});
function downloadStopped() {
  const E = engine.value!;
  exportWorkbook(`stopped_purchase_orders_${E.SNAPD()}`, 'Stopped POs', [sheet('Stopped POs', E.POHEAD(), disc.value!.PS.map(E.POROW))]);
}
function downloadReport() {
  const E = engine.value!;
  const { R, need, withSt, withPo, sv, pv, byR, PS } = disc.value!;
  const head = [
    'Item code',
    'Item',
    'UOM',
    'Reason',
    'Decision date',
    'Days since',
    'Stock left',
    'Stock value (SAR)',
    'Open PO qty',
    'PO value (SAR)',
    'PO numbers',
    'Unit cost',
    'Action needed',
    'Decision taken',
    'Owner',
    'Due date',
  ];
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const rows = R.map((x) => [
    x.i,
    x.n,
    x.u,
    x.r,
    x.at,
    x.age ?? '',
    r2(x.st),
    x.stV != null ? r2(x.stV) : '',
    x.po,
    x.poV != null ? r2(x.poV) : '',
    [...new Set(x.P.map((p: any) => p.po))].join(' · '),
    x.c ?? '',
    en(E.DRACT[x.act]),
    '',
    '',
    '',
  ]);
  const sum: any[][] = [
    ['Report date', E.SNAPD()],
    ['Scope', E.WHF ? E.whn(E.WHF) : 'All warehouses'],
    ['Discontinuation decisions', R.length],
    ['Need a decision / action', need.length],
    ['Items still holding stock', withSt.length],
    ['Stock value left (SAR)', Math.round(sv)],
    ['Items with open POs', withPo.length],
    ['Open PO value (SAR)', Math.round(pv)],
    ['Closed', R.length - need.length],
    [],
    ['By reason', 'Items', 'Need action', 'Value left'],
    ...byR.map(([k, o]) => [k, o.n, o.act, Math.round(o.v)]),
  ];
  const poRows: any[][] = [];
  R.forEach((x) =>
    x.P.forEach((p: any) =>
      poRows.push([x.i, x.n, p.po, E.whn(p.w), p.q, x.c != null ? r2(p.q * x.c) : '', p.sup, p.exp, x.cx ? 'recorded ' + (x.cx.at || '').slice(0, 10) : 'not recorded']),
    ),
  );
  const stRows: any[][] = [];
  R.forEach((x) => x.W.forEach((w: any) => stRows.push([x.i, x.n, E.whn(w[0]), w[1], w[2] || x.u, x.c != null ? r2(w[1] * x.c) : ''])));
  exportWorkbook(`item_discontinuations_${E.SNAPD()}`, 'Discontinuations report', [
    sheet('Summary', ['Item', 'Value', '', ''], sum),
    sheet('Decisions', head, rows),
    sheet('Open POs', ['Item code', 'Item', 'PO', 'Warehouse', 'Open qty', 'Value (SAR)', 'Supplier', 'Expected', 'Cancellation'], poRows),
    sheet('Stock by warehouse', ['Item code', 'Item', 'Warehouse', 'Qty', 'UOM', 'Value (SAR)'], stRows),
    sheet('Stopped POs', E.POHEAD(), PS.map(E.POROW)),
  ]);
  msg.value = 'Report downloaded';
}
</script>

<template>
  <div v-if="top">
    <div class="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
      <button
        v-for="c in top"
        :key="c.k"
        class="card card-pad flex flex-col text-left transition-colors hover:bg-raised"
        :class="tab === c.g ? 'border-ink' : ''"
        @click="goCard(c.g)"
      >
        <span class="text-[13px] text-ink-2">{{ c.l }}</span>
        <span class="mt-2 text-[26px] leading-none font-medium tabular-nums" :class="c.warn && c.n ? 'text-bad' : ''">{{ fmt(c.n) }}</span>
        <span v-if="c.s" class="mt-auto pt-2 text-xs text-ink-3">{{ c.s }}</span>
      </button>
    </div>

    <div class="mb-6 inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-line bg-card p-1" role="tablist">
      <button
        v-for="[k, l] in TABS"
        :key="k"
        role="tab"
        class="h-8 rounded-md px-3 text-[13px] font-medium transition-colors"
        :class="tab === k ? 'bg-ink text-card' : 'text-ink-2 hover:bg-raised'"
        :aria-selected="tab === k"
        @click="setTab(k)"
      >
        {{ l }}
      </button>
    </div>

    <p v-if="msg" class="notice">{{ msg }}</p>
    <p v-if="err" class="error">{{ err }}</p>

    <!-- Decision & approval log -->
    <template v-if="tab === 'appr' && appr">
      <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div class="card card-pad">
          <span class="block text-[13px] text-ink-2">Awaiting your team</span>
          <span class="mt-2 block text-[26px] leading-none font-medium tabular-nums" :class="appr.mine.length ? 'text-bad' : ''">{{ fmt(appr.mine.length) }}</span>
        </div>
        <button
          v-for="c in appr.counts"
          :key="c.k"
          class="card card-pad text-left transition-colors hover:bg-raised"
          :class="apSt === c.k ? 'border-ink' : ''"
          :aria-pressed="apSt === c.k"
          @click="apSt = apSt === c.k ? '' : c.k"
        >
          <span class="block text-[13px] text-ink-2">{{ c.l }}</span>
          <span class="mt-2 block text-[26px] leading-none font-medium tabular-nums">{{ fmt(c.n) }}</span>
        </button>
      </div>
      <p class="mb-6 max-w-4xl text-[13px] text-ink-2">
        Approvals happen through the usual channels outside the app. The Warehouse and Procurement teams record each approval reference here, then execution. Every step is logged
        with the team and time.
      </p>
      <template v-if="!appr.view">
        <h2 class="mb-3 text-[17px] font-semibold">
          Awaiting your team
          <span class="font-normal text-ink-3 tabular-nums">({{ fmt(appr.mine.length) }})</span>
        </h2>
        <div class="mb-6 flex flex-col gap-3">
          <WfCard v-for="r in appr.mine.slice(0, mineLimit)" :key="r.id + (r.at || '')" :r="r" @saved="msg = $event" />
          <p v-if="!appr.mine.length" class="text-[13px] text-ink-3">Nothing awaiting your team.</p>
          <button v-if="appr.mine.length > mineLimit" class="btn btn-quiet btn-sm self-start" @click="mineLimit += 30">Show more ({{ fmt(appr.mine.length - mineLimit) }} left)</button>
        </div>
      </template>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">
          Decision log
          <span class="font-normal text-ink-3 tabular-nums">({{ fmt(appr.other.length) }})</span>
        </h2>
        <div class="flex flex-wrap gap-2">
          <select v-model="apType" class="input h-8 w-auto text-[13px]" aria-label="Type">
            <option value="">All types</option>
            <option v-for="t in appr.types" :key="t.k" :value="t.k">
              {{ t.l }}
            </option>
          </select>
          <select v-model="apSt" class="input h-8 w-auto text-[13px]" aria-label="Status">
            <option value="">All statuses</option>
            <option v-for="t in appr.sts" :key="t.k" :value="t.k">
              {{ t.l }}
            </option>
          </select>
          <button class="btn btn-quiet btn-sm" @click="downloadLog"><Download :size="14" :stroke-width="1.5" class="text-ink-2" />Download Excel</button>
        </div>
      </div>
      <div class="flex flex-col gap-3">
        <WfCard v-for="r in appr.other.slice(0, logLimit)" :key="r.id + (r.at || '')" :r="r" @saved="msg = $event" />
      </div>
      <p v-if="!appr.other.length" class="text-[13px] text-ink-3">No decisions yet.</p>
      <button v-if="appr.other.length > logLimit" class="btn btn-quiet btn-sm mt-4" @click="logLimit += 80">Show more ({{ fmt(appr.other.length - logLimit) }} left)</button>
    </template>

    <!-- Pending decision: idle items -->
    <template v-if="tab === 'hold' && hold">
      <p class="mb-6 max-w-4xl text-[13px] text-ink-2">
        Any item with no Oracle movement of any kind (issue, receipt, transfer, adjustment or return) for {{ hold.days }}+ consecutive days — which includes no usable stock for
        that long — leaves every calculation automatically and waits here for a decision. Any new movement, even after {{ hold.days }} days, makes it active again and idle days
        count from that date.
      </p>
      <div class="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          v-for="k in hold.kpis"
          :key="k.k"
          class="card card-pad text-left transition-colors hover:bg-raised"
          :class="hf === k.k ? 'border-ink' : ''"
          :aria-pressed="hf === k.k"
          @click="((hf = hf === k.k ? '' : k.k), (holdLimit = 150))"
        >
          <span class="block text-[13px] text-ink-2">{{ k.l }}</span>
          <span class="mt-2 block text-[26px] leading-none font-medium tabular-nums" :class="k.warn && k.n ? 'text-bad' : ''">{{ fmt(k.n) }}</span>
        </button>
      </div>
      <section class="card mb-6">
        <div class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 class="text-[17px] font-semibold">
            Pending-decision list
            <span class="font-normal text-ink-3 tabular-nums">({{ fmt(hold.R.length) }})</span>
          </h2>
          <div class="flex w-full flex-wrap gap-2 sm:w-auto">
            <div class="relative flex-1 sm:w-56 sm:flex-none">
              <Search :size="16" :stroke-width="1.5" class="absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
              <input v-model="hq" class="input h-8 pl-9 text-[13px]" placeholder="Search…" aria-label="Search items" @input="holdLimit = 150" />
            </div>
            <button class="btn btn-quiet btn-sm" @click="downloadHold"><Download :size="14" :stroke-width="1.5" class="text-ink-2" />Download Excel</button>
          </div>
        </div>
        <div class="mt-4 overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Idle days</th>
                <th class="num">Last issue</th>
                <th class="num">Last receipt</th>
                <th class="num">Last other movement</th>
                <th class="num">Usable stock</th>
                <th class="num">Non-usable</th>
                <th v-if="hold.hasC" class="num">Value</th>
                <th class="num">Open POs</th>
                <th>Decision</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="{ o, c, whs, pol, openAct } in hold.R.slice(0, holdLimit)" :key="o.i">
                <td class="min-w-[220px] py-2">
                  <span class="font-medium">{{ o.n }}</span>
                  <span class="code block">{{ o.i }}</span>
                  <span v-if="whs" class="block text-xs text-ink-3">{{ whs }}</span>
                </td>
                <td class="num font-medium">
                  {{ o.idle >= 999 ? 'none in 2026' : fmt(o.idle) }}
                </td>
                <td class="num whitespace-nowrap">{{ o.li || '—' }}</td>
                <td class="num whitespace-nowrap">{{ o.lr || '—' }}</td>
                <td class="num whitespace-nowrap">{{ o.lt || '—' }}</td>
                <td class="num whitespace-nowrap">
                  {{ o.st > 0 ? `${fmt(o.st)} ${o.u || ''}` : '0' }}
                </td>
                <td class="num">{{ o.nu ? fmt(o.nu) : '—' }}</td>
                <td v-if="hold.hasC" class="num">
                  {{ c ? fmt(o.st * c) : '—' }}
                </td>
                <td class="num">
                  <template v-if="o.po > 0"
                    ><span class="font-medium text-bad">{{ fmt(o.po) }}</span
                    ><span class="block text-xs text-ink-3">{{ pol }}</span></template
                  >
                  <template v-else>—</template>
                </td>
                <td class="py-2">
                  <div class="flex min-w-[260px] flex-wrap gap-1">
                    <button class="btn btn-quiet btn-sm" @click="keep(o, 30)">Keep active 30 days</button>
                    <button class="btn btn-quiet btn-sm" @click="keep(o, 0)">Keep permanently</button>
                    <button class="btn btn-quiet btn-sm" @click="discontinue(o)">Discontinue</button>
                    <template v-if="o.st > 0">
                      <button v-if="openAct" class="text-[13px] text-good hover:text-ink" @click="setTab('appr')">Open stock action — in the decision log</button>
                      <button v-else class="btn btn-quiet btn-sm" @click="stockAction(o)">Stock action</button>
                    </template>
                  </div>
                </td>
              </tr>
              <tr v-if="!hold.R.length">
                <td :colspan="hold.hasC ? 10 : 9" class="py-8 text-center text-ink-3">No items awaiting a decision.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="hold.R.length > holdLimit" class="px-5 py-4">
          <button class="btn btn-quiet btn-sm" @click="holdLimit += 150">Show more ({{ fmt(hold.R.length - holdLimit) }} left)</button>
        </div>
        <div v-else class="h-2" />
      </section>
      <section v-if="hold.keep.length" class="card">
        <h2 class="px-5 pt-5 text-[17px] font-semibold">
          Items kept active by decision
          <span class="font-normal text-ink-3 tabular-nums">({{ fmt(hold.keep.length) }})</span>
        </h2>
        <div class="mt-3 overflow-x-auto">
          <table class="table">
            <tbody>
              <tr v-for="[i, v] in hold.keep" :key="i">
                <td class="py-2">
                  <span class="font-medium">{{ v.n || i }}</span
                  ><span class="code block">{{ i }}</span>
                </td>
                <td class="whitespace-nowrap">
                  {{ v.until ? 'until ' + v.until : 'Permanent' }}
                </td>
                <td class="text-[13px] text-ink-2">{{ v.r || '' }}</td>
                <td class="text-right">
                  <button class="text-[13px] text-good hover:text-ink" :disabled="busy" @click="unkeep(i)">Remove</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="h-2" />
      </section>
    </template>

    <!-- Discontinuations report -->
    <template v-if="tab === 'discr' && disc">
      <p class="mb-6 max-w-4xl text-[13px] text-ink-2">
        A summary of every item-discontinuation decision and what is left of it: stock in the warehouses (Oracle on-hand, all subinventories) and open purchase orders, valued at
        item cost, with the action each item still needs. Download it as Excel for the decision meeting — it has two empty columns for the decision taken and the owner.
      </p>
      <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <button
          v-for="k in disc.kpis"
          :key="k.f"
          class="card card-pad flex flex-col text-left transition-colors hover:bg-raised"
          :class="drf === k.f ? 'border-ink' : ''"
          :aria-pressed="drf === k.f"
          @click="drf = k.f"
        >
          <span class="text-[13px] text-ink-2">{{ k.l }}</span>
          <span class="mt-2 text-[26px] leading-none font-medium tabular-nums" :class="k.warn ? 'text-bad' : ''">{{ k.v }}</span>
          <span class="mt-auto pt-2 text-xs text-ink-3 tabular-nums">{{ k.s }}</span>
        </button>
      </div>
      <p v-if="disc.nc" class="mb-4 text-[13px] text-ink-3">{{ fmt(disc.nc) }} items with stock or a PO have no cost in the cost file — not valued.</p>

      <div class="mb-6 grid gap-4 lg:grid-cols-2">
        <section class="card min-w-0">
          <h2 class="px-5 pt-5 text-[17px] font-semibold">By reason</h2>
          <div class="mt-3 overflow-x-auto">
            <table class="table">
              <thead>
                <tr>
                  <th>Reason</th>
                  <th class="num">Items</th>
                  <th class="num">Need action</th>
                  <th class="num">Value left (SAR)</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="[k, o] in disc.byR" :key="k">
                  <td>{{ k }}</td>
                  <td class="num">{{ fmt(o.n) }}</td>
                  <td class="num" :class="o.act ? 'font-medium' : ''">
                    {{ fmt(o.act) }}
                  </td>
                  <td class="num">
                    {{ disc.hasCost ? fmt(Math.round(o.v)) : '—' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="h-2" />
        </section>
        <section class="card card-pad min-w-0">
          <h2 class="mb-4 text-[17px] font-semibold">Action needed</h2>
          <div v-for="a in disc.actions" :key="a.k" class="mb-3">
            <div class="flex items-start justify-between gap-3 text-[13px]">
              <span
                ><span class="badge mr-1" :class="a.cls">{{ fmt(a.n) }}</span
                >{{ a.l }}</span
              >
              <span v-if="disc.hasCost" class="font-medium whitespace-nowrap tabular-nums">{{ fmt(Math.round(a.v)) }}</span>
            </div>
            <div class="mt-1 h-1.5 rounded-full bg-raised">
              <div class="h-full rounded-full bg-tan" :style="{ width: a.pct + '%' }" />
            </div>
          </div>
          <button class="btn btn-sm mt-2" @click="downloadReport"><Download :size="14" :stroke-width="1.5" />Download the report</button>
          <p class="mt-2 text-xs text-ink-3">Sheets: Summary · Decisions · Open POs · Stock by warehouse · Stopped POs.</p>
        </section>
      </div>

      <section class="card mb-6">
        <div class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 class="text-[17px] font-semibold">
            Stopped purchase orders
            <span class="font-normal text-ink-3 tabular-nums">({{ fmt(disc.PL.length) }})</span>
          </h2>
          <button class="btn btn-quiet btn-sm" @click="downloadStopped"><Download :size="14" :stroke-width="1.5" class="text-ink-2" />Download stopped POs</button>
        </div>
        <p class="mt-2 max-w-4xl px-5 text-[13px] text-ink-2">
          <template v-if="disc.H"
            >Every PO line on a discontinued item, from the start of the year to today, with each line’s Oracle status (PO Details Report uploaded on {{ disc.upDate }}).</template
          >
          <template v-else
            >Every purchase-order line on a discontinued item, from the PO report uploaded on {{ disc.upDate }}. Upload the PO Details Report to see what was actually cancelled in
            Oracle.</template
          >
        </p>
        <div class="mt-4 grid grid-cols-1 gap-3 px-5 sm:grid-cols-2 xl:grid-cols-4">
          <button
            v-for="k in disc.pkpis"
            :key="k.f"
            class="rounded-lg border border-line p-4 text-left transition-colors hover:bg-raised"
            :class="pf === k.f ? 'border-ink' : ''"
            :aria-pressed="pf === k.f"
            @click="pf = k.f"
          >
            <span class="block text-[13px] text-ink-2">{{ k.l }}</span>
            <span class="mt-1 block text-[22px] leading-none font-medium tabular-nums" :class="k.warn && k.a.lines ? 'text-bad' : ''">{{ fmt(k.a.lines) }}</span>
            <span class="mt-1 block text-xs text-ink-3 tabular-nums">
              lines · {{ fmt(k.a.items) }} items<template v-if="disc.hasCost && k.a.v"> · {{ M(k.a.v) }} SAR</template>
              <template v-if="k.sub"><br />{{ k.sub }}</template>
            </span>
          </button>
        </div>
        <p v-if="disc.aft" class="error mx-5 mt-4">
          {{ fmt(disc.aft) }} lines are on POs approved after the item was discontinued — review them with Procurement ("after decision" column).
        </p>
        <p v-if="disc.nv" class="mt-3 px-5 text-[13px] text-ink-3">{{ fmt(disc.nv) }} lines have no value (no price and no cost).</p>
        <div class="mt-4 flex flex-wrap gap-1 px-5">
          <button v-for="[k, l] in disc.pseg" :key="k" class="btn btn-sm" :class="pf === k ? '' : 'btn-quiet'" :aria-pressed="pf === k" @click="pf = k">
            {{ l }}
          </button>
        </div>
        <div class="mt-4 overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Status</th>
                <th>PO</th>
                <th>Item</th>
                <th>Warehouse</th>
                <th>Supplier</th>
                <th class="num">Qty</th>
                <th class="num">Value (SAR)</th>
                <th class="num">{{ disc.H ? 'PO approved' : 'Need-by' }}</th>
                <th>Reason</th>
                <th class="num">Decided</th>
                <th class="num">Cancellation recorded</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(p, k) in disc.PL" :key="k">
                <td class="min-w-[160px] py-2">
                  <span class="badge h-auto py-0.5 whitespace-normal" :class="p.cls">{{ p.st }}</span
                  ><span v-if="p.os" class="block text-xs text-ink-3">Oracle: {{ p.os }}</span>
                </td>
                <td class="py-2">
                  <span class="font-medium">{{ p.po }}</span
                  ><span v-if="p.ln" class="block text-xs text-ink-3">line {{ p.ln }}</span>
                </td>
                <td class="min-w-[200px] py-2">
                  <button class="text-left font-medium hover:text-good" @click="openItem(p.i)">
                    {{ p.n }}</button
                  ><span class="code block">{{ p.i }}</span>
                </td>
                <td class="whitespace-nowrap">{{ p.wn }}</td>
                <td class="min-w-[140px]">{{ p.sup || '—' }}</td>
                <td class="num whitespace-nowrap">
                  {{ fmt(p.q) }}
                  <span class="text-xs text-ink-3">{{ p.u || '' }}</span>
                </td>
                <td class="num">
                  {{ p.v != null ? fmt(Math.round(p.v)) : '—' }}
                </td>
                <td class="num whitespace-nowrap">{{ p.d || '—' }}<span v-if="p.after" class="badge badge-bad mt-0.5 flex w-fit">after decision</span></td>
                <td class="min-w-[130px]">{{ p.r || '—' }}</td>
                <td class="num whitespace-nowrap">{{ p.at || '—' }}</td>
                <td class="num whitespace-nowrap">{{ p.cxat || '—' }}</td>
              </tr>
              <tr v-if="!disc.PL.length">
                <td colspan="11" class="py-8 text-center text-ink-3">No purchase orders in this view.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="h-2" />
      </section>

      <section class="card">
        <div class="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 class="text-[17px] font-semibold">
            Decisions and what is left
            <span class="font-normal text-ink-3 tabular-nums">({{ fmt(disc.L.length) }})</span>
          </h2>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="[k, l] in [
                ['need', 'Need action'],
                ['st', 'With stock'],
                ['po', 'With PO'],
                ['closed', 'Closed'],
                ['all', 'All'],
              ]"
              :key="k"
              class="btn btn-sm"
              :class="drf === k ? '' : 'btn-quiet'"
              :aria-pressed="drf === k"
              @click="drf = k"
            >
              {{ l }}
            </button>
          </div>
        </div>
        <div class="mt-4 overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Reason</th>
                <th class="num">Decided</th>
                <th>Stock by warehouse</th>
                <th class="num">Stock value</th>
                <th>Open POs</th>
                <th class="num">PO value</th>
                <th>Action needed</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="x in disc.L" :key="x.i">
                <td class="min-w-[200px] py-2">
                  <button class="text-left font-medium hover:text-good" @click="openItem(x.i)">
                    {{ x.n }}</button
                  ><span class="code block">{{ x.i }}</span>
                </td>
                <td class="min-w-[130px]">{{ x.r || '—' }}</td>
                <td class="num whitespace-nowrap">
                  {{ x.at || '—' }}<span v-if="x.age != null" class="block text-xs text-ink-3">{{ fmt(x.age) }} days ago</span>
                </td>
                <td class="py-2 text-[13px]">
                  <span v-for="(w, k) in x.W" :key="k" class="block whitespace-nowrap"
                    >{{ w.w }}:
                    <span class="font-medium tabular-nums">{{ fmt(w.q) }}</span>
                    {{ w.u }}</span
                  >
                  <template v-if="!x.W.length">—</template>
                </td>
                <td class="num">
                  <template v-if="x.st > 0">{{ x.stV != null ? fmt(Math.round(x.stV)) : 'no cost' }}</template>
                  <template v-else>—</template>
                </td>
                <td class="py-2 text-[13px]">
                  <span v-for="(p, k) in x.P" :key="k" class="block min-w-[200px]">
                    <span class="font-medium">{{ p.po }}</span> · <span class="tabular-nums">{{ fmt(p.q) }}</span> · {{ p.wn }}<template v-if="p.exp"> · {{ p.exp }}</template>
                    <span v-if="p.sup" class="block text-xs text-ink-3">{{ p.sup }}</span>
                  </span>
                  <template v-if="!x.P.length">—</template>
                  <span v-if="x.cx" class="block text-xs text-ink-3">cancellation recorded {{ (x.cx.at || '').slice(0, 10) }}</span>
                </td>
                <td class="num">
                  <template v-if="x.po > 0">{{ x.poV != null ? fmt(Math.round(x.poV)) : 'no cost' }}</template>
                  <template v-else>—</template>
                </td>
                <td class="min-w-[190px] py-2">
                  <span class="badge h-auto py-0.5 whitespace-normal" :class="x.actCls">{{ x.act }}</span>
                </td>
              </tr>
              <tr v-if="!disc.L.length">
                <td colspan="8" class="py-8 text-center text-ink-3">No decisions in this view.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="px-5 py-4 text-[13px] text-ink-3">
          To restore an item or record PO cancellation: Settings → “Discontinued items”.<template v-if="disc.whf"> · Scope: {{ disc.whf }}</template>
        </p>
      </section>
    </template>

    <Modal v-if="ask" :title="ask.title" @close="ask = null">
      <p class="mb-4 code">{{ ask.item }}</p>
      <div class="field">
        <label class="label" for="dec-ask">{{ ask.label }}</label>
        <input id="dec-ask" v-model="answer" class="input" @keydown.enter="submitAsk" />
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-quiet" @click="ask = null">Cancel</button>
        <button class="btn" :disabled="!answer.trim() || busy" @click="submitAsk">Save</button>
      </div>
    </Modal>
  </div>
</template>
