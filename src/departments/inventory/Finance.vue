<script setup lang="ts">
import { computed, h, ref, watch, type FunctionalComponent } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';

// The artifact's "Financial impact" tab (renderFin) with its stock analysis and the warehouse capacity tab (renderCap).
const { engine, version } = useEngine();
const router = useRouter();

// A labelled bar: label, track with a filled share, value text (the artifact's .hb rows).
const Bar: FunctionalComponent<{ label: string; pct: number; color: string; value: string; onClick?: () => void }> = (p) =>
  h(
    p.onClick ? 'button' : 'div',
    {
      class: ['grid w-full grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-3 py-1 text-left text-[13px]', p.onClick ? 'cursor-pointer rounded hover:bg-raised' : ''],
      onClick: p.onClick,
    },
    [
      h('span', { class: 'truncate text-ink-2', title: p.label }, p.label),
      h('span', { class: 'h-2 overflow-hidden rounded-full bg-raised' }, [h('span', { class: 'block h-full rounded-full', style: { width: Math.max(0, Math.min(100, p.pct)) + '%', background: p.color } })]),
      h('span', { class: 'text-right font-medium tabular-nums' }, p.value),
    ],
  );

const R = (x: number | null | undefined) => fmt(Math.round(x || 0));
const M = (x: number) => (x >= 1e6 ? fmt(x / 1e6, 2) + ' M' : fmt(x / 1e3, 0) + ' k');
const COL: Record<string, string> = { so: '#C2564A', ov: '#D4B38B', a: '#B9AFA3', ok: '#84C6B2', slow: '#6F665A', sl: '#948B81', hold: '#B9AFA3', disc: '#8E8A84', out: '#D6CDC2' };

// ---------- what-if and Finance inputs ----------
const whatIf = ref<Record<string, number>>({});
const inputs = ref<Record<string, string>>({});
const saveMsg = ref('');
const saving = ref(false);
watch(
  () => engine.value,
  (E: any) => {
    if (!E) return;
    const F = E.store.fin || {};
    inputs.value = Object.fromEntries((E.FIN_IN as any[]).map(([k]) => [k, F[k] === '' || F[k] == null ? '' : String(F[k])]));
  },
  { immediate: true },
);
async function saveInputs() {
  const E: any = engine.value;
  if (!E) return;
  saving.value = true;
  const n: Record<string, number | ''> = {};
  for (const [k] of E.FIN_IN as any[]) n[k] = inputs.value[k] === '' || inputs.value[k] == null ? '' : +inputs.value[k];
  E.store.fin = n;
  const m = await E.put('cfg/fin', n);
  saving.value = false;
  version.value++;
  saveMsg.value = m === 'denied' ? 'You do not have edit rights' : E.savedTxt(m);
}

// ---------- the financial dashboard (renderFin) ----------
const fin = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const F = E.store.fin || {};
  const usedDef = new Set<string>();
  const W = whatIf.value;
  const v = (k: string): number | null => {
    if (W[k] != null) return W[k];
    if (!(F[k] === '' || F[k] == null)) return +F[k];
    if (E.DEFIN[k] != null) {
      usedDef.add(k);
      return E.DEFIN[k];
    }
    return null;
  };
  const its: any[] = E.scopeItems();
  const hasC = !!E.store.cost;
  const ovI = its.filter((a) => a.ov);
  let exV: number | null = null,
    leftV: number | null = null,
    leftQ = 0,
    deferN = 0;
  if (hasC) {
    exV = 0;
    leftV = 0;
    ovI.forEach((a) => {
      const c = E.costOf(a.i);
      if (c) exV! += E.excessQ(a) * c;
    });
  }
  const SV = E.stockVal(),
    SA = SV ? SV.get(E.WHF) : null,
    slowV: number | null = SA ? E.svSlow(SA) : null,
    slowP = SA && SA.T ? slowV! / SA.T : null;
  const PSv: any[] = E.psScope(),
    palAct = PSv.reduce((s, p) => s + (p.act || 0), 0),
    palCap = PSv.reduce((s, p) => s + (p.cap || 0), 0);
  const palSlow = slowP != null && palAct ? Math.round(palAct * slowP) : null;
  its
    .filter((a) => a.poQ > 0 && (a.ov || a.isA))
    .forEach((a) => {
      const Rp = E.recPlan(a);
      if (!Rp) return;
      deferN++;
      const l = Rp.r ? Rp.left : Rp.pend;
      leftQ += l;
      if (hasC) {
        const c = E.costOf(a.i);
        if (c) leftV! += l * c;
      }
    });
  const tg = v('tgt');
  const invRed = tg != null && hasC && exV != null ? (exV * tg) / 100 : null;
  const L: { k: string; name: string; formula: string; val: number | null; needs: string[] }[] = [];
  const add = (k: string, name: string, formula: string, val: number | null, needs: (string | null)[]) => L.push({ k, name, formula, val, needs: needs.filter(Boolean) as string[] });
  add('cap', 'Cash released (one-off)', `excess value above maximum from the model${exV != null ? ' (SAR ' + fmt(Math.round(exV)) + ')' : ''} × target cut`, invRed, [tg == null ? 'target cut' : null, !hasC ? 'item-cost file' : null]);
  add('hold', 'Lower carrying cost (yearly)', 'cash released × carrying %', invRed != null && v('carry') != null ? (invRed * v('carry')!) / 100 : null, [tg == null ? 'target cut' : null, v('carry') == null ? 'carrying cost' : null]);
  const palF = tg != null && palSlow != null ? (palSlow * tg) / 100 : null;
  add(
    'space',
    'Space saving (yearly)',
    `pallets freed (${palSlow == null ? '—' : fmt(palSlow)} slow pallets × target = ${palF == null ? '—' : fmt(palF, 0)}) × position cost × 12`,
    palF != null && v('pal') != null ? palF * v('pal')! * 12 : null,
    [tg == null ? 'target cut' : null, v('pal') == null ? 'pallet position cost' : null, palSlow == null ? 'on-hand and capacity reports' : null],
  );
  add('wo', 'Fewer write-offs (yearly)', 'annual write-off × reduction %', v('wo') != null && v('woR') != null ? (v('wo')! * v('woR')!) / 100 : null, [v('wo') == null ? 'write-off value' : null, v('woR') == null ? 'reduction %' : null]);
  add('em', 'Fewer urgent shipments (yearly)', 'monthly count × reduction × cost × 12', v('emN') != null && v('emC') != null && v('emR') != null ? ((v('emN')! * v('emR')!) / 100) * v('emC')! * 12 : null, [v('emN') == null ? 'count' : null, v('emC') == null ? 'cost' : null, v('emR') == null ? 'reduction' : null]);
  add('tr', 'Less transport and transfers (yearly)', 'monthly trips × reduction × cost × 12', v('trN') != null && v('trC') != null && v('trR') != null ? ((v('trN')! * v('trR')!) / 100) * v('trC')! * 12 : null, [v('trN') == null ? 'trips' : null, v('trC') == null ? 'cost' : null, v('trR') == null ? 'reduction' : null]);
  add('hd', 'Less handling and re-handling (yearly)', 'monthly hours × reduction × hourly cost × 12', v('hdH') != null && v('hdC') != null && v('hdR') != null ? ((v('hdH')! * v('hdR')!) / 100) * v('hdC')! * 12 : null, [v('hdH') == null ? 'hours' : null, v('hdC') == null ? 'hourly cost' : null, v('hdR') == null ? 'reduction' : null]);
  const yr = L.filter((x) => x.k !== 'cap' && x.val != null).reduce((s, x) => s + x.val!, 0);
  const yrAll = L.filter((x) => x.k !== 'cap').every((x) => x.val != null);
  const impl = v('impl');
  const roi = impl! > 0 && yr > 0 ? ((yr - impl!) / impl!) * 100 : null;
  const capV = L.find((z) => z.k === 'cap')?.val ?? null;

  const T = its.length || 1;
  const segs = [
    ['so', 'Near stockout', COL.so, its.filter((a) => a.so).length],
    ['ov', 'Overstock', COL.ov, its.filter((a) => !a.so && a.ov).length],
    ['a', 'Slow', COL.a, its.filter((a) => !a.so && !a.ov && a.isA).length],
    ['ok', 'Healthy', COL.ok, its.filter((a) => !a.so && !a.ov && !a.isA).length],
  ] as [string, string, string, number][];
  const topOv = its
    .filter((a) => a.ov && a.covInc != null && a.covInc !== Infinity)
    .sort((x, y) => y.covInc - x.covInc)
    .slice(0, 6);
  const mx = Math.max(1, ...topOv.map((a) => a.covInc));
  const src = (
    [
      ['hold', 'Lower holding cost', '#84C6B2'],
      ['space', 'Space saving', '#D4B38B'],
      ['wo', 'Fewer write-offs', '#C2564A'],
      ['em', 'Fewer urgent shipments', '#2B8A74'],
      ['tr', 'Less transport', '#B6956D'],
      ['hd', 'Less handling', '#B9AFA3'],
    ] as [string, string, string][]
  ).map(([k, l, c]) => ({ k, l, c, v: L.find((z) => z.k === k)?.val ?? null }));
  const smx = Math.max(1, ...src.map((x) => x.v || 0));
  const Wf: any[] = E.wfView();
  const recN = E.autoPR().length + its.filter((a) => a.poQ > 0 && E.recFix(a)).length;
  const okN = Wf.filter((r) => r.st === 'ok' || r.st === 'done').length;
  const doneN = Wf.filter((r) => r.st === 'done').length;
  const estT = Object.keys(W).length ? ' · what-if (not saved)' : usedDef.size ? ' · estimate (deck assumptions)' : ' · per Finance inputs';

  // deferral of deliveries and purchase requests
  const carry = v('carry') || 0;
  const SN = E.SNAPD();
  const poRows: any[] = (E.store.up && E.store.up.po && E.store.up.po.rows) || [];
  const poExp = (po: string, i: string, w: string) => {
    const r = poRows.find((r) => r[2] === po && r[1] === i && r[0] === w);
    return r ? { exp: r[5] || '', q: +r[3] || 0 } : { exp: '', q: 0 };
  };
  const plans = Wf.filter((r) => r.type === 'plan' && r.st !== 'rej').map((r) => {
    const o = poExp(r.po, r.i, r.w);
    return { i: r.i, po: r.po, w: r.w, st: r.st, orig: o.exp, open: o.q, parts: (r.parts || []).map((p: any) => [p[0], p[1]]) };
  });
  const fAct = E.deferFin(plans.filter((x) => x.st === 'ok' || x.st === 'done'), carry);
  const fPend = E.deferFin(plans.filter((x) => !(x.st === 'ok' || x.st === 'done')), carry);
  const planned = new Set(plans.map((x) => x.i));
  const recs: any[] = [],
    recLeft: any[] = [];
  let recLeftV = 0;
  its
    .filter((a) => a.poQ > 0 && (a.ov || a.isA) && !planned.has(a.i))
    .forEach((a) => {
      const Rp = E.recPlan(a);
      if (!Rp || !Rp.r) return;
      const ex: Record<string, string> = {};
      (a.inc ? a.inc.po : []).forEach((x: any) => (ex[x[0]] = x[3] || ''));
      Rp.tr.forEach((t: any) => t.parts.forEach(([po, w, q]: any) => recs.push({ i: a.i, po, w, orig: ex[po] || '', open: 0, parts: [[q, t.date]] })));
      const c = E.costOf(a.i);
      if (c && Rp.left > 0) {
        recLeftV += Rp.left * c;
        recLeft.push({ i: a.i, po: [...new Set((a.inc ? a.inc.po : []).map((x: any) => x[0]))].join(' · '), w: '', q: Rp.left, c, v: Rp.left * c, orig: '', nd: '', k: 0, cs: 0, cut: 1 });
      }
    });
  const fRec = E.deferFin(recs, carry);
  const PRs: any[] = E.autoPR();
  let prWait = 0,
    prWaitD = 0,
    prNc = 0;
  const prL: any[] = [];
  PRs.forEach((x) => {
    const c = E.costOf(x.a.i);
    if (!c) {
      prNc++;
      return;
    }
    const value = x.qty * c;
    if (x.late || !x.ob || x.ob <= SN) return;
    const k = E.days(SN, x.ob);
    prWait += value;
    prWaitD += value * k;
    prL.push({ i: x.a.i, po: '', w: '', q: x.qty, c, v: value, orig: SN, nd: x.ob, k, cs: (((value * carry) / 100) * Math.min(k, 365)) / 365, cut: 0 });
  });
  const prCs = prWait ? (((prWait * carry) / 100) * Math.min(365, prWaitD / prWait)) / 365 : 0;
  const defer = [
    { g: 'act', l: 'Approved delivery plans', st: 'actual — approved by Warehouses', n: fAct.n, dv: fAct.dv, days: fAct.dv ? fAct.days : null, cs: fAct.cs, rv: fAct.rv as number | null, list: fAct.L },
    { g: 'pend', l: 'Delivery plans awaiting approval', st: 'expected — uploaded by Procurement', n: fPend.n, dv: fPend.dv, days: fPend.dv ? fPend.days : null, cs: fPend.cs, rv: fPend.rv as number | null, list: fPend.L },
    {
      g: 'rec',
      l: 'System rescheduling recommendations',
      st: 'expected — not yet sent as a plan · "not delivered" = not needed within 12 months',
      n: new Set(recs.map((x) => x.i)).size,
      dv: fRec.dv,
      days: fRec.dv ? fRec.days : null,
      cs: fRec.cs,
      rv: ((fRec.rv || 0) + recLeftV) as number | null,
      list: fRec.L.concat(recLeft),
    },
    {
      g: 'pr',
      l: 'Suggested purchase requests',
      st: `expected — of ${fmt(PRs.length)} suggested requests: the value that can wait until the order-by date without a stockout risk`,
      n: PRs.length,
      dv: prWait,
      days: prWait ? prWaitD / prWait : null,
      cs: prCs,
      rv: null as number | null,
      list: prL,
    },
  ];
  const deferTot = { dv: fAct.dv + fPend.dv + fRec.dv + prWait, cs: fAct.cs + fPend.cs + fRec.cs + prCs, rv: fAct.rv + fPend.rv + fRec.rv + recLeftV };
  const noCost = fAct.nc + fPend.nc + fRec.nc + prNc;
  const capList = ovI
    .map((a) => {
      const c = E.costOf(a.i);
      const q = E.excessQ(a);
      return c && q > 0 ? { i: a.i, po: '', w: '', q, c, v: q * c, orig: '', nd: '', k: 0, cs: 0, cut: 0 } : null;
    })
    .filter(Boolean) as any[];
  const leftList: any[] = [];
  its
    .filter((a) => a.poQ > 0 && (a.ov || a.isA))
    .forEach((a) => {
      const Rp = E.recPlan(a);
      if (!Rp) return;
      const l = Rp.r ? Rp.left : Rp.pend;
      const c = E.costOf(a.i);
      if (l > 0) leftList.push({ i: a.i, po: [...new Set((a.inc ? a.inc.po : []).map((x: any) => x[0]))].join(' · '), w: '', q: l, c: c || 0, v: c ? l * c : 0, orig: '', nd: '', k: 0, cs: 0, cut: 1 });
    });

  // expiry risk
  const lots: any[] = [];
  its.forEach((a) => E.lotsOf(a).forEach((x: any) => lots.push(x)));
  const exB = lots.length ? (E.EXB as any[]).slice(0, 5).map((b) => ({ l: en(b[1]), c: b[3], all: lots.filter((x) => E.exBand(x) === b) })) : [];
  const exMx = Math.max(1, ...exB.map((b) => b.all.length));

  const free = PSv.reduce((s, p) => s + p.free, 0);
  return {
    L, yr, yrAll, roi, capV, estT, usedDef, carry, tgt: v('tgt'), pal: v('pal'), hasC, exV, leftV, leftQ, deferN, SV, SA, slowV, slowP, palAct, palCap, palSlow,
    ovN: ovI.length, ovFix: ovI.filter((a) => a.poQ > 0 && E.recFix(a)).length, T, segs, topOv, mx, src, smx, recN, okN, doneN, defer, deferTot, noCost,
    capList, leftList, exB, exMx, free, hasLots: lots.length > 0,
    flow: [
      ['System recommendations', recN, 'automatic PRs + delivery rescheduling'],
      ['Approved decisions', okN, 'executed in Oracle: ' + fmt(doneN)],
      ['Executed in Oracle', doneN, 'impact is measured after execution'],
    ] as [string, number, string][],
  };
});

// ---------- control and data quality (controlHTML) ----------
const control = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const its: any[] = E.ITEMS;
  const n = its.length || 1;
  const dup = its.filter((a) => {
    const m: Record<string, number> = {};
    (a.inc ? a.inc.po : []).forEach((x: any) => (m[x[4]] = (m[x[4]] || 0) + 1));
    return Object.values(m).some((v) => v >= 2);
  }).length;
  const late30 = its.filter((a) => (a.inc ? a.inc.po : []).some((x: any) => x[3] && E.lateD(x[3]) > 30)).length;
  const dq = its.filter((a) => a.dq).length;
  const staleTr = its.filter((a) => (a.inc ? a.inc.tr : []).some((x: any) => !E.trOk(x))).length;
  const fsn = its.map((a) => {
    const w = (a.wk && a.wk[0] ? a.wk[0] : []).filter((v: number) => v > 0).length;
    return w >= 12 ? 'F' : w >= 6 ? 'S' : 'N';
  });
  const food = its.filter((a) => !E.noExp(a)).length;
  return {
    n,
    prot: [
      ['Several POs for the same item and warehouse', dup, '#C2564A'],
      ['POs more than 30 days late', late30, '#B0473C'],
      ['POs flagged “check data”', dq, '#D4B38B'],
      ['In-transit transfers older than 30 days', staleTr, '#B9AFA3'],
    ] as [string, number, string][],
    fsn: [
      ['F', 'Fast: issued in 12+ weeks', fsn.filter((x) => x === 'F').length, '#2B8A74'],
      ['S', 'Slow: 6–11 weeks', fsn.filter((x) => x === 'S').length, '#D4B38B'],
      ['N', 'Non-moving: under 6', fsn.filter((x) => x === 'N').length, '#B9AFA3'],
    ] as [string, string, number, string][],
    comp: [
      ['Supplier known (last PO)', its.filter((a) => E.supOf(a.i)).length, n],
      ['Unit cost', its.filter((a) => E.costOf(a.i)).length, n],
      ['Expiry — of food items (report / manual / shelf life)', its.filter((a) => E.lotsOf(a).length).length, food || n],
      ['Units per pallet', 0, n],
    ] as [string, number, number][],
    hasCost: !!E.store.cost,
  };
});

// ---------- stock health trend (KH) ----------
const trend = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return [] as any[];
  const KH = E.KH || {};
  return Object.keys(KH)
    .sort()
    .map((d) => ({ d, ...KH[d] }));
});

// ---------- stock value (valueHomeHTML, whValHTML) ----------
const value = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E || !E.store.cost) return null;
  const V = E.stockVal();
  if (!V) return { V: null } as any;
  const whf: string = E.WHF;
  const O = V.get(whf);
  const parts = (E.SVST as any[]).filter(([k]) => (O.st[k] || 0) > 0).map(([k, l, c]) => ({ k, l: en(l), c: COL[k] || c, v: O.st[k] as number }));
  const base = { V, O, whf, T: O.T as number, ok: (O.st.ok || 0) as number, exc: O.exc as number, slow: E.svSlow(O) as number, parts, date: V.date, nc: [...O.ncI] as string[] };
  if (!whf) {
    const rows = (Object.values(V.W) as any[])
      .sort((x, y) => y.T - x.T)
      .map((o) => ({ w: o.w, name: E.whn(o.w), nc: o.nc, T: o.T, main: o.sub.main || 0, spoil: (o.sub.def || 0) + (o.sub.exp || 0), stg: o.sub.stg || 0, slow: E.svSlow(o), n: o.n }));
    const A = V.A;
    return { ...base, rows, tot: { T: A.T, main: A.sub.main || 0, spoil: (A.sub.def || 0) + (A.sub.exp || 0), stg: A.sub.stg || 0, slow: E.svSlow(A), n: A.n }, detail: null };
  }
  const sub = [
    { k: 'main', l: en(E.SVSUB[0][1]), c: '#2B8A74', v: O.sub.main || 0 },
    { k: 'spoil', l: 'Spoilage (damaged / expired)', c: '#C2564A', v: (O.sub.def || 0) + (O.sub.exp || 0) },
    { k: 'stg', l: en(E.SVSUB[4][1]), c: '#D4B38B', v: O.sub.stg || 0 },
  ];
  const detail = {
    share: V.A.T ? (O.T / V.A.T) * 100 : 0,
    n: O.n,
    nc: O.nc,
    sub,
    subTot: sub.reduce((s, x) => s + x.v, 0),
    reasons: ['spoil', 'idle', 'exp'].map((rk) => ({ l: en(E.SVR[rk]), v: O.rs[rk] as number })),
    subs: (Object.entries(O.subs) as [string, any][])
      .sort((x, y) => y[1].v - x[1].v)
      .map(([sb, x]) => ({ sb: sb === '—' ? 'no subinventory' : sb, type: en(((E.SVSUB as any[]).find((d) => d[0] === x.cl) || [0, [x.cl, x.cl]])[1]), k: x.cl === 'def' || x.cl === 'exp' ? 'spoil' : x.cl === 'stg' ? 'stg' : 'main', v: x.v as number })),
    cats: (Object.entries(O.cat) as [string, number][]).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ l: E.catN(k) as string, v })),
    top: (O.rows as any[]).filter((r) => r.v != null).sort((x, y) => y.v - x.v).slice(0, 15),
  };
  return { ...base, rows: null, tot: null, detail };
});
function setWh(w: string) {
  const E: any = engine.value;
  if (!E) return;
  E.WHF = w;
  version.value++;
}

// Value detail drawer (openVal)
const vd = ref<{ k: string; w: string } | null>(null);
const vdLim = ref(150);
function openVal(k: string, w?: string) {
  vdLim.value = 150;
  vd.value = { k, w: w ?? (engine.value as any)?.WHF ?? '' };
}
const strip = (s: string) => String(s || '').replace(/<br>/g, ' | ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const vdData = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E || !vd.value) return null;
  const V = E.stockVal();
  if (!V) return null;
  const { k, w } = vd.value;
  const O = V.get(w);
  const X: any[] = E.vdRows(V, k, w);
  const tot = X.reduce((t, x) => t + x.v, 0);
  const title = en(E.VDK[k] || ((E.SVST as any[]).find((d) => d[0] === k) || [0, [k, k]])[1]);
  const byW = !w ? (Object.values(V.W) as any[]).map((o) => [o.w, E.vdRows(V, k, o.w).reduce((t: number, x: any) => t + x.v, 0)] as [string, number]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]) : [];
  const byR = k === 'slow' ? (['spoil', 'idle', 'exp'] as const).map((rk) => [en(E.SVR[rk]), O.rs[rk]] as [string, number]) : null;
  return { V, O, X, tot, title, byW, byR, def: E.vdDef(k) as string, whName: w ? E.whn(w) : 'all warehouses', why: (r: any) => strip(E.vdWhy(r, k)), nc: [...O.ncI] as string[], items: new Set(X.map((x) => x.r.i)).size };
});
function vdExport() {
  const d = vdData.value;
  if (!d || !vd.value) return;
  exportWorkbook(`Stock value ${d.title} ${vd.value.w || 'all'} ${d.V.date}`, `${d.title} — ${d.whName}`, [
    {
      name: d.title,
      rows: d.X,
      columns: [
        { header: 'Warehouse', value: (x: any) => x.r.w, width: 22 },
        { header: 'Item', value: (x: any) => x.r.i, width: 14 },
        { header: 'Description', value: (x: any) => x.r.n, width: 40 },
        { header: 'UOM', value: (x: any) => x.r.u, width: 8 },
        { header: 'Qty', value: (x: any) => Math.round((x.v / x.r.c) * 100) / 100, format: '#,##0.##' },
        { header: 'Cost', value: (x: any) => x.r.c, format: '#,##0.00' },
        { header: 'Value', value: (x: any) => Math.round(x.v * 100) / 100, format: '#,##0' },
        { header: 'Reason', value: (x: any) => d.why(x.r), width: 60 },
      ],
    },
  ]);
}
function svExport(w: string) {
  const E: any = engine.value;
  const V = E?.stockVal();
  if (!V) return;
  const st = (k: string) => en(((E.SVST as any[]).find((x) => x[0] === k) || [0, [k, k]])[1]);
  const rows = (V.rows(w) as any[]).slice().sort((x, y) => (y.v || 0) - (x.v || 0));
  exportWorkbook(`Stock value ${w || 'all'} ${V.date}`, `Stock value — ${w ? E.whn(w) : 'all warehouses'}`, [
    {
      name: 'Stock value',
      rows,
      columns: [
        { header: 'Warehouse', value: (r: any) => r.w, width: 22 },
        { header: 'Item', value: (r: any) => r.i, width: 14 },
        { header: 'Description', value: (r: any) => r.n, width: 40 },
        { header: 'UOM', value: (r: any) => r.u, width: 8 },
        { header: 'Qty', value: (r: any) => r.q, format: '#,##0.##' },
        { header: 'Cost', value: (r: any) => r.c ?? '', format: '#,##0.00' },
        { header: 'Value', value: (r: any) => (r.v == null ? '' : Math.round(r.v * 100) / 100), format: '#,##0' },
        { header: 'Stagnant qty', value: (r: any) => r.slowQ || 0, format: '#,##0.##' },
        { header: 'Stagnant value', value: (r: any) => (r.v == null ? '' : Math.round(r.slowV * 100) / 100), format: '#,##0' },
        { header: 'Stagnant reason', value: (r: any) => r.rs.map((x: any) => en(E.SVR[x.k])).join(' + '), width: 30 },
        { header: 'Status', value: (r: any) => st(r.s), width: 18 },
        { header: 'Idle days', value: (r: any) => r.idle ?? '' },
        { header: 'Last issue', value: (r: any) => r.li || '' },
        { header: 'Last receipt', value: (r: any) => r.lr || '' },
        { header: 'Last Oracle transaction', value: (r: any) => r.lt || '' },
      ],
    },
  ]);
}

// Financial detail drawer (finDrawer)
const fd = ref<{ title: string; list: any[]; carry: number | null; tgt: number | null } | null>(null);
const fdLim = ref(150);
const fdData = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E || !fd.value) return null;
  const L = fd.value.list.slice().sort((a, b) => (b.cs || 0) - (a.cs || 0) || (b.v || 0) - (a.v || 0));
  const hasD = L.some((x) => x.nd);
  const tot = L.reduce((t, x) => t + (x.cut || (hasD && !(x.k > 0)) ? 0 : x.v), 0);
  const same = hasD ? L.reduce((t, x) => t + (!x.cut && !(x.k > 0) ? x.v : 0), 0) : 0;
  const cut = L.reduce((t, x) => t + (x.cut ? x.v : 0), 0);
  const cs = L.reduce((t, x) => t + (x.cs || 0), 0);
  const rows = L.map((x) => {
    const a = E.IT[x.i];
    return { ...x, name: a ? itemName(E, a.n) : x.i, wn: x.w ? E.whn(x.w) : '', u: a ? E.uomOf(x.i, a) : '' };
  });
  return { rows, hasD, tot, same, cut, cs, n: new Set(L.map((x) => x.i)).size };
});
function openFin(title: string, list: any[], tgt?: number | null) {
  fdLim.value = 150;
  fd.value = { title, list, carry: fin.value?.carry ?? null, tgt: tgt ?? null };
}
function fdExport() {
  const d = fdData.value;
  if (!d || !fd.value) return;
  exportWorkbook(`Financial impact ${(engine.value as any)?.SNAPD()}`, fd.value.title, [
    {
      name: 'Details',
      rows: d.rows,
      columns: [
        { header: 'Item code', value: (x: any) => x.i, width: 14 },
        { header: 'Item', value: (x: any) => x.name, width: 40 },
        { header: 'Warehouse', value: (x: any) => x.wn, width: 20 },
        { header: 'PO', value: (x: any) => x.po || '', width: 14 },
        { header: 'Qty', value: (x: any) => Math.round(x.q * 100) / 100, format: '#,##0.##' },
        { header: 'Unit cost', value: (x: any) => x.c || '', format: '#,##0.00' },
        { header: 'Value (SAR)', value: (x: any) => Math.round((x.v || 0) * 100) / 100, format: '#,##0' },
        { header: 'Not delivered', value: (x: any) => (x.cut ? 'Yes' : '') },
        { header: 'Original date', value: (x: any) => x.orig || '' },
        { header: 'New date', value: (x: any) => x.nd || '' },
        { header: 'Days later', value: (x: any) => x.k || '' },
        { header: 'Carrying cost avoided (SAR)', value: (x: any) => Math.round((x.cs || 0) * 100) / 100, format: '#,##0' },
      ],
    },
  ]);
}

// ---------- ABC, top 20, monthly stock ----------
const ABCC: Record<string, string> = { A: '#2B8A74', B: '#D4B38B', C: '#C2564A' };
const abc = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const its: any[] = E.scopeItems();
  const n: Record<string, number> = { A: 0, B: 0, C: 0 };
  its.forEach((a) => n[a.abc || 'B']++);
  return { T: its.length || 1, parts: ['A', 'B', 'C'].map((k) => ({ k, n: n[k], l: en(E.ABCN[k]), c: ABCC[k] })) };
});
function openAbc(k: string) {
  const E: any = engine.value;
  if (!E) return;
  E.IXV.abc = k;
  E.IXV.lim = 60;
  router.push('/d/inventory/items');
}
const t20by = ref<string>('q');
const t20base = ref<string>('st');
const top20 = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const val = (a: any) => {
    const q = t20base.value === 'st' ? +a.st || 0 : E.useV(a.fw > 0 ? a.fw : a.rate || 0) || 0;
    if (t20by.value === 'q') return q;
    const c = E.costOf(a.i);
    return c ? q * c : 0;
  };
  const L = (E.scopeItems() as any[])
    .map((a) => ({ a, v: val(a) }))
    .filter((x) => x.v > 0)
    .sort((x, y) => y.v - x.v)
    .slice(0, 20);
  return { L, mx: Math.max(1, ...L.map((x) => x.v)), useLabel: E.useL('الاستهلاك', 'use') as string, noCost: t20by.value === 'v' && !E.store.cost };
});
const msvBy = ref<string>('q');
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mstock = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  if (msvBy.value === 'v' && !E.store.cost) return { noV: true, rows: [] as any[], bars: [] as any[] };
  E.MSV.by = msvBy.value;
  const Rr: any[] = E.monthlyStock();
  const lab = (r: any) => (r.lab ? r.lab.slice(8, 10) + ' ' + MN[+r.lab.slice(5, 7) - 1] : 'End ' + MN[+r.m.slice(5, 7) - 1]);
  const why = (r: any) => {
    const d = r.close - r.open;
    if (Math.abs(d) < Math.max(1, r.open * 0.005)) return 'About flat';
    if (r.res) return d > 0 ? 'Actual stock rose: receipts above consumption' : 'Actual stock fell: consumption above receipts';
    if (r.rec > r.iss * 1.15) return 'PO receipts above consumption';
    if (r.iss > r.rec * 1.15) return 'Consumption above receipts (drawing stock down)';
    return 'Receipts close to consumption';
  };
  const rows = Rr.map((r) => ({ ...r, label: lab(r), why: why(r), d: r.close - r.open, p: r.open ? ((r.close - r.open) / r.open) * 100 : 0, top: (r.top || []).map(([i, v]: [string, number]) => ({ i, v, n: E.IT[i] ? itemName(E, E.IT[i].n) : i })) }));
  const fdt: string = E.addD(E.DATA.snap, -111);
  const bars = [{ l: fdt.slice(8, 10) + ' ' + MN[+fdt.slice(5, 7) - 1], v: Rr[0].open as number, est: true as boolean }].concat(
    Rr.map((r) => ({ l: r.lab ? r.lab.slice(8, 10) + ' ' + MN[+r.lab.slice(5, 7) - 1] : MN[+r.m.slice(5, 7) - 1], v: r.close as number, est: !!r.est })),
  );
  return { noV: false, rows, bars };
});
// Bars start from a floor below the smallest value (the artifact's chart does not begin at zero)
const msScale = computed(() => {
  const b = mstock.value?.bars ?? [];
  if (!b.length) return { lo: 0, hi: 1 };
  const lo = Math.min(...b.map((x) => x.v)),
    hi = Math.max(...b.map((x) => x.v));
  const pad = (hi - lo) * 0.25 || hi * 0.1 || 1;
  return { lo: Math.max(0, lo - pad), hi };
});

// ---------- capacity (renderCap / capHomeHTML) ----------
const cap = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const th = E.TH();
  const P: any[] = Object.values(E.PS);
  if (!P.length) return null;
  const capT = P.reduce((s, p) => s + p.cap, 0),
    act = P.reduce((s, p) => s + p.act, 0);
  const regs = [...new Set(P.map((p) => p.reg))];
  const rows = regs.flatMap((r) => P.filter((p) => p.reg === r).map((p, j) => ({ ...p, region: j ? '' : E.rgn(r), name: E.phn(p) })));
  return {
    th, cap: capT, act, label: E.CAPW().label || '—', n: P.length, notOk: P.filter((p) => p.st !== 'ok').length, rows,
    bars: P.slice().sort((x, y) => (y.u || 0) - (x.u || 0)).map((p) => ({ ...p, name: E.phn(p).replace(/ \(.*\)/, '') })),
  };
});
const capTone = (st: string) => (st === 'crit' ? 'badge-bad' : st === 'warn' ? 'badge-tan' : st === 'na' ? '' : 'badge-good');
const capText = (st: string) => (st === 'crit' ? 'Full' : st === 'warn' ? 'Near full' : st === 'na' ? '—' : 'Available');
const capColor = (st: string) => (st === 'crit' ? '#C2564A' : st === 'warn' ? '#D4B38B' : '#84C6B2');
const whf = computed(() => {
  version.value;
  return ((engine.value as any)?.WHF as string) || '';
});
function toggleWh(org: string) {
  if (!org) return;
  setWh(whf.value === org ? '' : org);
}
const whn = (w: string) => (engine.value as any)?.whn(w) ?? w;
const nm = (a: any) => itemName(engine.value as any, a.n);
const finIn = computed(() => (engine.value as any)?.FIN_IN ?? []);
const defin = computed(() => (engine.value as any)?.DEFIN ?? {});
const slowDays = computed(() => (engine.value as any)?.SLOW_DAYS ?? 90);

// navigation the artifact does from this tab
function goStock(card: string, seg: string | null = null) {
  const E: any = engine.value;
  if (E) Object.assign(E.PD, { card, seg, sort: null });
  router.push('/d/inventory/stock');
}
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
const setWhatIf = (k: string, v: number) => (whatIf.value = { ...whatIf.value, [k]: v });
const seg = (on: boolean) => (on ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink');
</script>

<template>
  <p v-if="!fin" class="text-ink-3">Loading…</p>
  <template v-else>
    <!-- headline -->
    <div class="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <button class="text-left" @click="scrollTo('fincalc')"><StatCard label="Expected yearly saving" :value="fin.yr > 0 ? Math.round(fin.yr) : null" unit="SAR" :detail="fin.yr > 0 ? 'yearly' + fin.estT : 'needs Finance inputs'" /></button>
      <button class="text-left" @click="openFin('Cash released — excess above maximum', fin.capList, fin.tgt)"><StatCard label="Cash released" :value="fin.capV != null ? Math.round(fin.capV) : null" unit="SAR" :detail="fin.capV != null ? 'one-off' + fin.estT : 'needs Finance inputs'" /></button>
      <button class="text-left" @click="openFin('PO quantity not needed within 12 months', fin.leftList)">
        <StatCard label="PO quantity not needed in 12 months" :value="fin.leftV != null ? Math.round(fin.leftV) : fin.leftQ" :unit="fin.leftV != null ? 'SAR' : 'units'" :detail="fin.leftV != null ? fmt(Math.round(fin.leftQ)) + ' units · from Oracle data' : 'value needs the cost file'" />
      </button>
      <button class="text-left" @click="scrollTo('fincap')">
        <StatCard label="Free space now" :value="fin.free" unit="pallet positions" :detail="fin.pal ? 'worth ' + fmt(Math.round(fin.free * fin.pal)) + ' SAR / month' + (fin.usedDef.has('pal') ? ' (assumed)' : '') : undefined" />
      </button>
    </div>

    <!-- deferral of deliveries and purchase requests -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Financial result of rescheduling deliveries and purchase requests</h2>
      <div class="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-raised px-4 py-3 text-[13px]">
        <span class="font-medium">Try the assumptions</span>
        <label class="flex items-center gap-2 text-ink-2">Carrying cost
          <input type="range" min="5" max="40" step="1" :value="fin.carry" class="w-32 accent-[#2B8A74]" @change="setWhatIf('carry', +($event.target as HTMLInputElement).value)" />
          <span class="w-10 font-medium text-ink tabular-nums">{{ fmt(fin.carry) }}%</span>
        </label>
        <label class="flex items-center gap-2 text-ink-2">Target cut
          <input type="range" min="5" max="50" step="1" :value="fin.tgt || 0" class="w-32 accent-[#2B8A74]" @change="setWhatIf('tgt', +($event.target as HTMLInputElement).value)" />
          <span class="w-10 font-medium text-ink tabular-nums">{{ fmt(fin.tgt || 0) }}%</span>
        </label>
        <template v-if="Object.keys(whatIf).length">
          <span class="badge badge-tan">What-if — not saved</span>
          <button class="btn btn-quiet btn-sm" @click="whatIf = {}">Back to the saved figures</button>
        </template>
        <span v-else class="text-ink-3">{{ fin.usedDef.has('carry') ? 'Current values: deck assumptions' : 'Current values: Finance inputs' }}</span>
      </div>
      <div class="mt-4 overflow-x-auto">
        <table class="table">
          <thead>
            <tr><th>Source</th><th class="num">Items / plans</th><th class="num">Delivery value moved later (SAR)</th><th class="num">Avg deferral (days)</th><th class="num">Carrying cost avoided (SAR)</th><th class="num">Quantity not delivered (SAR)</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in fin.defer" :key="d.g" class="cursor-pointer hover:bg-raised" tabindex="0" @click="openFin(d.l, d.list)" @keydown.enter="openFin(d.l, d.list)">
              <td class="py-2"><span class="font-medium">{{ d.l }}</span><span class="block max-w-md text-xs text-ink-3">{{ d.st }}</span></td>
              <td class="num">{{ fmt(d.n) }}</td>
              <td class="num">{{ R(d.dv) }}</td>
              <td class="num">{{ d.days != null ? fmt(d.days) : '—' }}</td>
              <td class="num font-medium">{{ R(d.cs) }}</td>
              <td class="num">{{ d.rv == null ? '—' : R(d.rv) }}</td>
            </tr>
            <tr class="font-medium"><td>Total</td><td /><td class="num">{{ R(fin.deferTot.dv) }}</td><td /><td class="num">{{ R(fin.deferTot.cs) }}</td><td class="num">{{ R(fin.deferTot.rv) }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="hint mt-3">
        Value = quantity × item cost. Deferral = from the arrival date in the PO report (or today if past) to the new date. Carrying cost avoided = value × rate × deferral days ÷ 365 (capped at one year). “Not delivered” = what a plan cuts from the open quantity, or what the item does not need within 12 months — cash not spent if the PO is reduced or cancelled. Actual = plans approved by Warehouses; the rest is expected until approved.<template v-if="fin.noCost"> {{ fmt(fin.noCost) }} lines without cost are not valued.</template>
      </p>
    </section>

    <div class="mb-6 grid gap-6 lg:grid-cols-2">
      <section class="card card-pad">
        <div class="flex items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Stock by status</h2><span class="text-[13px] text-ink-3">item count <span class="font-medium text-ink tabular-nums">{{ fmt(fin.T) }}</span></span></div>
        <div class="mt-4 flex h-10 overflow-hidden rounded-lg">
          <button v-for="s in fin.segs.filter((x) => x[3])" :key="s[0]" class="h-full text-xs font-medium tabular-nums" :style="{ width: (s[3] / fin.T) * 100 + '%', background: s[2], color: s[0] === 'so' ? '#fff' : '#1D1B17' }" :title="`${s[1]}: ${fmt(s[3])}`" @click="goStock('all', s[0])">
            {{ s[3] / fin.T >= 0.06 ? fmt((s[3] / fin.T) * 100) + '%' : '' }}
          </button>
        </div>
        <div class="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
          <span v-for="s in fin.segs" :key="s[0]" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" :style="{ background: s[2] }" />{{ s[1] }} · {{ fmt(s[3]) }}</span>
        </div>
        <p class="hint mt-3">{{ fin.hasC ? 'SAR values are in the table below.' : 'The split by value appears after the item-cost file is uploaded.' }}</p>
      </section>
      <section class="card card-pad">
        <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Most overstocked items</h2><span class="text-[13px] text-ink-3">days of cover with incoming (log scale)</span></div>
        <div class="mt-3">
          <Bar v-for="a in fin.topOv" :key="a.i" :label="nm(a)" :pct="Math.max(4, (Math.log10(Math.max(1, a.covInc)) / Math.log10(Math.max(10, fin.mx))) * 100)" color="#D4B38B" :value="fmt(a.covInc) + ' d'" @click="openItem(a.i)" />
          <p v-if="!fin.topOv.length" class="text-[13px] text-ink-3">No overstocked items.</p>
        </div>
      </section>
      <section class="card card-pad">
        <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Expected saving sources</h2><span class="text-[13px] text-ink-3">yearly total <span class="font-medium text-ink tabular-nums">{{ fin.yr > 0 ? fmt(fin.yr) + ' SAR' : '—' }}</span></span></div>
        <div class="mt-3"><Bar v-for="s in fin.src" :key="s.k" :label="s.l" :pct="s.v ? (s.v / fin.smx) * 100 : 0" :color="s.c" :value="s.v != null ? fmt(s.v) : '—'" /></div>
        <p class="hint mt-3">Values appear after Finance and Operations enter the inputs below.</p>
      </section>
      <section class="card card-pad">
        <div class="flex items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Expiry risk</h2><RouterLink to="/d/inventory/aging" class="btn btn-quiet btn-sm">Open</RouterLink></div>
        <div v-if="fin.hasLots" class="mt-3"><Bar v-for="b in fin.exB" :key="b.l" :label="b.l" :pct="(b.all.length / fin.exMx) * 100" :color="b.c" :value="`${fmt(b.all.length)} lots · potential loss ${fmt(b.all.filter((x: any) => x.risk > 0).length)}`" /></div>
        <div v-else class="mt-3 text-[13px] text-ink-2"><p class="font-medium text-ink">No expiry data yet</p><p>Needs an Oracle report with lot numbers and expiry dates (Lot / Expiry).</p></div>
      </section>
    </div>

    <!-- decision flow -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Decision, execution, financial check</h2><span class="text-[13px] text-ink-3">From recommendation to tangible financial impact</span></div>
      <div class="mt-4 grid gap-3 sm:grid-cols-3">
        <div v-for="(s, j) in fin.flow" :key="j" class="rounded-lg bg-raised p-4">
          <p class="text-[13px] text-ink-2"><span class="mr-1 text-ink-3 tabular-nums">{{ j + 1 }}</span>{{ s[0] }}</p>
          <p class="mt-1 text-2xl font-medium tabular-nums">{{ fmt(s[1]) }}</p>
          <p class="text-xs text-ink-3">{{ s[2] }}</p>
        </div>
      </div>
    </section>

    <!-- stock health trend -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Stock health trend</h2><span class="text-[13px] text-ink-3">builds day by day from uploaded data · item counts</span></div>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Day</th><th class="num">Near stockout</th><th class="num">Overstock</th><th class="num">Slow</th><th class="num">Healthy</th></tr></thead>
          <tbody>
            <tr v-for="t in trend.slice(-10).reverse()" :key="t.d"><td>{{ t.d }}</td><td class="num">{{ fmt(t.so) }}</td><td class="num">{{ fmt(t.ov) }}</td><td class="num">{{ fmt(t.a) }}</td><td class="num">{{ fmt(t.ok) }}</td></tr>
          </tbody>
        </table>
      </div>
      <p v-if="trend.length < 2" class="hint mt-3">Only one day so far; the trend appears after more days are uploaded.</p>
    </section>

    <!-- control and data quality -->
    <template v-if="control">
      <h2 class="mb-3 text-[17px] font-semibold">Control and data quality</h2>
      <div class="mb-6 grid gap-6 lg:grid-cols-2">
        <section class="card card-pad">
          <h3 class="text-[15px] font-semibold">Value protection</h3>
          <div class="mt-3"><Bar v-for="p in control.prot" :key="p[0]" :label="p[0]" :pct="(p[1] / control.n) * 100" :color="p[2]" :value="fmt(p[1])" /></div>
          <p class="hint mt-3">Opportunities: merge duplicate POs, follow up suppliers on late ones, and correct unusual quantities before any financial calculation.</p>
        </section>
        <section class="card card-pad">
          <div class="flex flex-wrap items-baseline justify-between gap-3"><h3 class="text-[15px] font-semibold">Movement class (FSN)</h3><span class="text-[13px] text-ink-3">by issuing weeks out of the last 16</span></div>
          <div class="mt-3 flex h-9 overflow-hidden rounded-lg">
            <span v-for="f in control.fsn.filter((x) => x[2])" :key="f[0]" class="grid h-full place-items-center text-xs font-medium tabular-nums" :style="{ width: (f[2] / control.n) * 100 + '%', background: f[3], color: f[0] === 'F' ? '#fff' : '#1D1B17' }">{{ f[0] }} · {{ fmt(f[2]) }}</span>
          </div>
          <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
            <span v-for="f in control.fsn" :key="f[0]" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" :style="{ background: f[3] }" />{{ f[1] }}</span>
          </div>
          <p class="hint mt-3">{{ control.hasCost ? 'ABC by value is in “Stock analysis” below (from the cost file).' : 'ABC by value needs the item-cost file; until then, issue regularity focuses attention on fast movers.' }}</p>
        </section>
        <section class="card card-pad lg:col-span-2">
          <div class="flex flex-wrap items-baseline justify-between gap-3"><h3 class="text-[15px] font-semibold">Data completeness</h3><span class="badge badge-bad">Incomplete data: incomplete recommendation</span></div>
          <div class="mt-3 grid gap-x-8 sm:grid-cols-2">
            <Bar v-for="c in control.comp" :key="c[0]" :label="c[0]" :pct="(c[1] / c[2]) * 100" :color="c[1] / c[2] > 0.8 ? '#84C6B2' : c[1] / c[2] > 0.3 ? '#D4B38B' : '#C2564A'" :value="fmt((c[1] / c[2]) * 100) + '%'" />
          </div>
        </section>
      </div>
    </template>

    <!-- calculation details and inputs -->
    <h2 class="mb-3 text-[17px] font-semibold">Calculation details and inputs</h2>
    <p class="notice">
      The stock figures below are calculated from your uploaded data (Oracle on-hand × cost file, and the capacity report) and update with every upload. The saving is an expected estimate, not a realized result: until Finance and Operations enter their figures, the team’s financial-deck assumptions are used (carrying 20%, target cut 20%, write-offs 1.2M cut 25%, 15 urgent shipments × 3,000 cut 35%, 100 trips × 700 cut 20%, pallet position 50, implementation 350k) and marked as estimates. Actual measurement is a before / after comparison.
    </p>
    <div class="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <button class="card card-pad text-left" :disabled="!fin.SA" @click="openVal('T')">
        <p class="text-2xl font-medium tabular-nums">{{ fin.SA ? fmt(fin.SA.T / 1e6, 2) + ' M' : '—' }}</p>
        <p class="mt-1 text-[13px] text-ink-2">{{ fin.SA ? `Inventory value (Oracle on-hand ${fin.SV.date} × cost)` : 'Inventory value — needs the on-hand report and cost file' }}</p>
      </button>
      <button class="card card-pad text-left" :disabled="!fin.SA" @click="openVal('slow')">
        <p class="text-2xl font-medium tabular-nums">{{ fin.slowV != null ? fmt(fin.slowV / 1e6, 2) + ' M' : '—' }}</p>
        <p class="mt-1 text-[13px] text-ink-2">Stagnant stock (spoilage + idle {{ slowDays }}+ days + expired){{ fin.slowP != null ? ' · ' + fmt(fin.slowP * 100, 1) + '%' : '' }}</p>
      </button>
      <div class="card card-pad">
        <p class="text-2xl font-medium tabular-nums">{{ fin.palSlow != null ? fmt(fin.palSlow) : '—' }}</p>
        <p class="mt-1 text-[13px] text-ink-2">{{ fin.palSlow != null ? `pallets estimated for slow stock = ${fmt(fin.palAct)} occupied × ${fmt((fin.slowP ?? 0) * 100, 1)}% (${fmt(fin.palCap ? (fin.palSlow / fin.palCap) * 100 : 0, 1)}% of space)` : 'slow pallets — needs the capacity report' }}</p>
      </div>
      <div class="card card-pad"><p class="text-2xl font-medium tabular-nums">{{ fmt(fin.ovN) }}</p><p class="mt-1 text-[13px] text-ink-2">overstock / approaching items (model)</p></div>
      <div class="card card-pad"><p class="text-2xl font-medium tabular-nums">{{ fmt(fin.deferN) }}</p><p class="mt-1 text-[13px] text-ink-2">items with a PO suggested for rescheduling</p></div>
      <div class="card card-pad"><p class="text-2xl font-medium tabular-nums">{{ fmt(fin.ovFix) }}</p><p class="mt-1 text-[13px] text-ink-2">overstock cases solved by rescheduling deliveries alone</p></div>
    </div>

    <div id="fincalc" class="mb-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
      <section class="card card-pad min-w-0">
        <h2 class="text-[17px] font-semibold">Expected financial impact</h2>
        <div class="mt-3 overflow-x-auto">
          <table class="table">
            <thead><tr><th>Item</th><th>Method</th><th class="num">Value (SAR)</th></tr></thead>
            <tbody>
              <tr v-for="x in fin.L" :key="x.k">
                <td class="py-2 font-medium">{{ x.name }}</td>
                <td class="py-2 text-[13px] text-ink-2">{{ x.formula }}</td>
                <td class="num"><span v-if="x.val != null" class="font-medium">{{ fmt(x.val) }}</span><span v-else class="text-[13px] text-bad">needs: {{ x.needs.join(', ') }}</span></td>
              </tr>
              <tr class="font-medium"><td>Total yearly saving</td><td class="text-[13px] font-normal text-ink-3">{{ fin.yrAll ? '' : '(completed items only)' }}</td><td class="num">{{ fin.yr > 0 ? fmt(fin.yr) : '—' }}</td></tr>
              <tr><td class="font-medium">ROI (first year)</td><td class="text-[13px] text-ink-2">(yearly saving − implementation cost) ÷ implementation cost</td><td class="num">{{ fin.roi != null ? fmt(fin.roi) + '%' : '—' }}</td></tr>
            </tbody>
          </table>
        </div>
        <h3 class="mt-6 mb-1 text-[15px] font-semibold">What the model measures now (real quantities)</h3>
        <div class="overflow-x-auto">
          <table class="table">
            <tbody>
              <tr><td>Value above the 90-day maximum</td><td class="num">{{ fin.exV != null ? fmt(fin.exV) + ' SAR' : 'needs the item-cost file' }}</td></tr>
              <tr>
                <td>Stagnant stock value (spoilage + idle {{ slowDays }}+ days + expired)</td>
                <td class="num"><button v-if="fin.slowV != null" class="underline decoration-dotted" @click="openVal('slow')">{{ R(fin.slowV) }} SAR</button><span v-else>needs the item-cost file</span></td>
              </tr>
              <tr><td>PO quantity not needed within 12 months (per the recommendation)</td><td class="num">{{ fmt(fin.leftQ) }} units<template v-if="fin.leftV != null"> · {{ fmt(fin.leftV) }} SAR</template></td></tr>
              <tr><td>Free pallets in warehouses now</td><td class="num">{{ fmt(fin.free) }}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="card card-pad">
        <h2 class="text-[17px] font-semibold">Inputs (from Finance and Operations)</h2>
        <form class="mt-4" @submit.prevent="saveInputs">
          <div v-for="[k, l] in finIn" :key="k" class="field mb-3">
            <label class="label" :for="'fin-' + k">{{ en(l) }}</label>
            <input :id="'fin-' + k" v-model="inputs[k]" type="number" step="any" min="0" class="input" :placeholder="defin[k] != null ? 'assumed: ' + defin[k] : ''" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <button class="btn" :disabled="saving">Save and calculate</button>
            <span class="text-[13px] text-ink-2">{{ saveMsg }}</span>
          </div>
        </form>
        <p class="hint mt-3">The target cut and expected percentages are team decisions, not results. After testing they are replaced by actual measurement.</p>
      </section>
    </div>

    <!-- stock analysis -->
    <h2 id="finana" class="mb-3 text-[17px] font-semibold">Stock analysis</h2>
    <section v-if="!value" class="card card-pad mb-6 text-[13px] text-ink-2">Upload the item-cost file (Uploads → Oracle item master) to show stock value and healthy stock value in SAR.</section>
    <section v-else-if="!value.V" class="card card-pad mb-6 text-[13px] text-ink-2">Needs the Oracle on-hand report.</section>
    <template v-else>
      <div class="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button class="text-left" @click="openVal('T')"><StatCard label="Stock value" :value="Math.round(value.T)" unit="SAR" :detail="value.whf ? whn(value.whf) : 'all warehouses'" /></button>
        <button class="text-left" @click="openVal('ok')"><StatCard label="Healthy stock" :value="value.T ? (value.ok / value.T) * 100 : 0" unit="%" :detail="M(value.ok) + ' SAR of total value'" /></button>
        <button class="text-left" @click="openVal('exc')"><StatCard label="Tied-up capital (above max)" :value="Math.round(value.exc)" unit="SAR" detail="usable stock above the maximum" /></button>
        <button class="text-left" @click="openVal('slow')"><StatCard label="Stagnant stock value" :value="Math.round(value.slow)" unit="SAR" :detail="(value.T ? fmt((value.slow / value.T) * 100, 1) : 0) + '% of stock value'" /></button>
      </div>
      <section class="card card-pad mb-6">
        <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Stock health by value</h2><span class="text-[13px] text-ink-3">click any part for the items and reasons</span></div>
        <div class="mt-4 flex h-9 overflow-hidden rounded-lg">
          <button v-for="p in value.parts" :key="p.k" class="h-full truncate px-1 text-xs font-medium" :style="{ width: (p.v / value.T) * 100 + '%', background: p.c, color: ['slow', 'so'].includes(p.k) ? '#fff' : '#1D1B17' }" :title="`${p.l}: ${R(p.v)} SAR`" @click="openVal(p.k)">
            {{ p.v / value.T >= 0.07 ? p.l.replace(/ \(.*$/, '') + ' ' + fmt((p.v / value.T) * 100) + '%' : '' }}
          </button>
        </div>
        <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
          <button v-for="p in value.parts" :key="p.k" class="flex items-center gap-1.5 text-left hover:text-ink" @click="openVal(p.k)"><span class="h-2.5 w-2.5 shrink-0 rounded-full" :style="{ background: p.c }" />{{ p.l }}: <span class="font-medium text-ink tabular-nums">{{ M(p.v) }}</span> ({{ value.T ? fmt((p.v / value.T) * 100) : 0 }}%)</button>
        </div>
      </section>

      <!-- by warehouse (all) -->
      <section v-if="value.rows" class="card card-pad mb-6">
        <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Stock value by warehouse</h2><span class="text-[13px] text-ink-3">Click a warehouse name for its detail, or any figure for its reasons</span></div>
        <div class="mt-3 overflow-x-auto">
          <table class="table">
            <thead><tr><th>Warehouse</th><th class="num">Value (SAR)</th><th class="num">Share</th><th class="num">Usable</th><th class="num">Spoilage</th><th class="num">Stage</th><th class="num">Stagnant</th><th class="num">Items</th></tr></thead>
            <tbody>
              <tr v-for="o in value.rows" :key="o.w">
                <td class="py-2"><button class="font-medium hover:underline" @click="setWh(o.w)">{{ o.name }}</button><span v-if="o.nc" class="block text-xs text-ink-3">{{ fmt(o.nc) }} without cost</span></td>
                <td class="num"><button class="font-medium underline decoration-dotted" @click="openVal('T', o.w)">{{ R(o.T) }}</button></td>
                <td class="num">{{ value.tot.T ? fmt((o.T / value.tot.T) * 100, 1) : 0 }}%</td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('main', o.w)">{{ R(o.main) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('spoil', o.w)">{{ R(o.spoil) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('stg', o.w)">{{ R(o.stg) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('slow', o.w)">{{ R(o.slow) }}</button> <span class="text-xs text-ink-3">{{ o.T ? fmt((o.slow / o.T) * 100) : 0 }}%</span></td>
                <td class="num">{{ fmt(o.n) }}</td>
              </tr>
              <tr class="font-medium">
                <td>Total</td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('T', '')">{{ R(value.tot.T) }}</button></td>
                <td class="num">100%</td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('main', '')">{{ R(value.tot.main) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('spoil', '')">{{ R(value.tot.spoil) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('stg', '')">{{ R(value.tot.stg) }}</button></td>
                <td class="num"><button class="underline decoration-dotted" @click="openVal('slow', '')">{{ R(value.tot.slow) }}</button> <span class="text-xs text-ink-3">{{ value.tot.T ? fmt((value.tot.slow / value.tot.T) * 100) : 0 }}%</span></td>
                <td class="num">{{ fmt(value.tot.n) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="hint mt-3">Source: Oracle on-hand report of {{ value.date }} (all subinventories) × item cost from the cost file. Click any figure for its detail and reasons.<template v-if="value.nc.length"> {{ fmt(value.nc.length) }} stocked items have no cost — not valued: {{ value.nc.join(', ') }}</template></p>
        <button class="btn btn-quiet btn-sm mt-3 gap-2" @click="svExport('')"><Download :size="14" :stroke-width="1.5" />Download detail</button>
      </section>

      <!-- one warehouse -->
      <section v-else-if="value.detail" class="card card-pad mb-6">
        <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Stock value detail — {{ whn(value.whf) }}</h2><button class="btn btn-quiet btn-sm" @click="setWh('')">All warehouses</button></div>
        <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <button class="rounded-lg bg-raised p-3 text-left" @click="openVal('T')"><p class="text-lg font-medium tabular-nums">{{ R(value.T) }}</p><p class="text-xs text-ink-2">Value (SAR)</p></button>
          <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(value.detail.share, 1) }}%</p><p class="text-xs text-ink-2">of the company total</p></div>
          <button class="rounded-lg bg-raised p-3 text-left" @click="openVal('slow')"><p class="text-lg font-medium tabular-nums">{{ R(value.slow) }}</p><p class="text-xs text-ink-2">Stagnant · {{ value.T ? fmt((value.slow / value.T) * 100, 1) : 0 }}%</p></button>
          <button class="rounded-lg bg-raised p-3 text-left" @click="openVal('exc')"><p class="text-lg font-medium tabular-nums">{{ R(value.exc) }}</p><p class="text-xs text-ink-2">Tied-up above max</p></button>
          <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(value.detail.n) }}</p><p class="text-xs text-ink-2">stocked items{{ value.detail.nc ? ' · ' + fmt(value.detail.nc) + ' without cost' : '' }}</p></div>
        </div>
        <div class="mt-6 grid gap-6 lg:grid-cols-2">
          <div class="min-w-0">
            <h3 class="mb-2 text-[15px] font-semibold">By location type</h3>
            <Bar v-for="s in value.detail.sub.filter((x: any) => x.v > 0)" :key="s.k" :label="s.l" :pct="value.detail.subTot ? (s.v / value.detail.subTot) * 100 : 0" :color="s.c" :value="`${R(s.v)} · ${fmt(value.detail.subTot ? (s.v / value.detail.subTot) * 100 : 0, 1)}%`" @click="openVal(s.k)" />
            <h3 class="mt-5 mb-2 text-[15px] font-semibold">By status</h3>
            <Bar v-for="p in value.parts" :key="p.k" :label="p.l" :pct="(p.v / value.T) * 100" :color="p.c" :value="`${R(p.v)} · ${fmt((p.v / value.T) * 100, 1)}%`" @click="openVal(p.k)" />
            <h3 class="mt-5 mb-2 text-[15px] font-semibold">Stagnant by reason</h3>
            <Bar v-for="r in value.detail.reasons" :key="r.l" :label="r.l" :pct="value.slow ? (r.v / value.slow) * 100 : 0" color="#6F665A" :value="R(r.v)" @click="openVal('slow')" />
            <h3 class="mt-5 mb-2 text-[15px] font-semibold">By category</h3>
            <Bar v-for="c in value.detail.cats" :key="c.l" :label="c.l" :pct="value.T ? (c.v / value.T) * 100 : 0" color="#D4B38B" :value="R(c.v)" />
          </div>
          <div class="min-w-0">
            <h3 class="mb-2 text-[15px] font-semibold">By subinventory</h3>
            <div class="overflow-x-auto">
              <table class="table">
                <thead><tr><th>Subinventory</th><th>Type</th><th class="num">Value (SAR)</th></tr></thead>
                <tbody>
                  <tr v-for="s in value.detail.subs" :key="s.sb"><td class="code">{{ s.sb }}</td><td class="text-[13px]">{{ s.type }}</td><td class="num"><button class="underline decoration-dotted" @click="openVal(s.k)">{{ R(s.v) }}</button></td></tr>
                  <tr class="font-medium"><td colspan="2">Total</td><td class="num">{{ R(value.T) }}</td></tr>
                </tbody>
              </table>
            </div>
            <h3 class="mt-5 mb-2 text-[15px] font-semibold">Top 15 items by value</h3>
            <div class="overflow-x-auto">
              <table class="table">
                <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Value</th></tr></thead>
                <tbody>
                  <tr v-for="r in value.detail.top" :key="r.i" class="cursor-pointer hover:bg-raised" @click="openItem(r.i)">
                    <td class="py-2"><span class="block max-w-[260px] truncate">{{ r.n }}</span><span class="code">{{ r.i }}</span><span v-if="r.slowQ > 0" class="block text-xs text-ink-3">stagnant: {{ fmt(r.slowQ) }} {{ r.u }}</span></td>
                    <td class="num">{{ fmt(r.q) }} {{ r.u }}</td>
                    <td class="num">{{ fmt(r.c, 2) }}</td>
                    <td class="num font-medium">{{ R(r.v) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p class="hint mt-4">Source: Oracle on-hand report of {{ value.date }} (all subinventories) × item cost from the cost file. Click any figure for its detail and reasons.<template v-if="value.nc.length"> {{ fmt(value.nc.length) }} stocked items have no cost — not valued: {{ value.nc.join(', ') }}</template></p>
        <button class="btn btn-quiet btn-sm mt-3 gap-2" @click="svExport(value.whf)"><Download :size="14" :stroke-width="1.5" />Download all warehouse items</button>
      </section>
    </template>

    <!-- ABC -->
    <section v-if="abc" class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">ABC classification (turnover and movement)</h2><span class="text-[13px] text-ink-3">click a class to list its items</span></div>
      <div class="mt-4 flex h-9 overflow-hidden rounded-lg">
        <button v-for="p in abc.parts.filter((x) => x.n)" :key="p.k" class="h-full text-xs font-medium tabular-nums" :style="{ width: (p.n / abc.T) * 100 + '%', background: p.c, color: p.k === 'B' ? '#1D1B17' : '#fff' }" @click="openAbc(p.k)">{{ p.k }} · {{ fmt(p.n) }}</button>
      </div>
      <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-2">
        <span v-for="p in abc.parts" :key="p.k" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" :style="{ background: p.c }" />{{ p.l }} · {{ fmt(p.n) }}</span>
      </div>
      <p class="hint mt-3">A: issued in 12+ of the last 16 weeks and turns 6+ times a year · C: issued in under 6 weeks or turns under twice a year · B: in between.</p>
    </section>

    <!-- top 20 -->
    <section v-if="top20" class="card card-pad mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Top 20 items</h2>
        <div class="flex flex-wrap gap-2">
          <div class="inline-flex rounded-lg border border-line-strong p-0.5 text-[13px]">
            <button class="rounded-md px-3 py-1" :class="seg(t20by === 'q')" @click="t20by = 'q'">Quantity</button>
            <button class="rounded-md px-3 py-1" :class="seg(t20by === 'v')" @click="t20by = 'v'">Value (SAR)</button>
          </div>
          <div class="inline-flex rounded-lg border border-line-strong p-0.5 text-[13px]">
            <button class="rounded-md px-3 py-1" :class="seg(t20base === 'st')" @click="t20base = 'st'">Stock</button>
            <button class="rounded-md px-3 py-1" :class="seg(t20base === 'use')" @click="t20base = 'use'">{{ top20.useLabel }}</button>
          </div>
        </div>
      </div>
      <p v-if="top20.noCost" class="mt-3 text-[13px] text-ink-2">Value needs the item-cost file (Item Code | Unit Cost).</p>
      <template v-else>
        <div class="mt-3">
          <Bar v-for="x in top20.L" :key="x.a.i" :label="nm(x.a)" :pct="(x.v / top20.mx) * 100" :color="ABCC[x.a.abc || 'B']" :value="fmt(x.v) + (t20by === 'v' ? ' SAR' : ' ' + (x.a.u || ''))" @click="openItem(x.a.i)" />
        </div>
        <p class="hint mt-3">Quantity in each item’s unit — for ranking only. Click a bar to open the item. Colour = ABC class.</p>
      </template>
    </section>

    <!-- monthly stock -->
    <section v-if="mstock" class="card card-pad mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Stock of all warehouses by month</h2>
        <div class="inline-flex rounded-lg border border-line-strong p-0.5 text-[13px]">
          <button class="rounded-md px-3 py-1" :class="seg(msvBy === 'q')" @click="msvBy = 'q'">Quantity</button>
          <button class="rounded-md px-3 py-1" :class="seg(msvBy === 'v')" @click="msvBy = 'v'">Value (SAR)</button>
        </div>
      </div>
      <p v-if="mstock.noV" class="mt-3 text-[13px] text-ink-2">Value needs the item-cost file.</p>
      <template v-else>
        <div class="mt-4 flex h-56 items-end gap-2 sm:gap-4" role="img" aria-label="Stock by month">
          <div v-for="(b, j) in mstock.bars" :key="j" class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span class="text-[11px] text-ink-2 tabular-nums">{{ b.v >= 1e6 ? fmt(b.v / 1e6, 1) + 'M' : fmt(b.v / 1e3) + 'k' }}</span>
            <div class="w-full max-w-12 rounded-t" :style="{ height: Math.max(2, ((b.v - msScale.lo) / (msScale.hi - msScale.lo || 1)) * 80) + '%', background: b.est ? '#D4B38B' : '#2B8A74' }" :title="`${fmt(b.v)} · ${b.est ? 'rebuilt' : 'actual'}`" />
            <span class="w-full truncate text-center text-[11px] text-ink-3">{{ b.l }}</span>
          </div>
        </div>
        <div class="mt-2 flex gap-4 text-[13px] text-ink-2">
          <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm bg-tan" />rebuilt from movements</span>
          <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" style="background: #2b8a74" />actual</span>
        </div>
        <div class="mt-4 overflow-x-auto">
          <table class="table">
            <thead><tr><th>Month</th><th class="num">Opening</th><th class="num">+ PO receipts</th><th class="num">− Consumption</th><th class="num">± Adjustments / other</th><th class="num">Closing</th><th class="num">Change</th><th>Main reason</th><th>Items with most impact</th></tr></thead>
            <tbody>
              <tr v-for="r in mstock.rows" :key="r.label">
                <td class="py-2"><span class="font-medium">{{ r.label }}</span><span class="block text-xs text-ink-3">{{ r.est ? 'rebuilt from movements' : 'actual' }}</span></td>
                <td class="num">{{ fmt(r.open) }}</td>
                <td class="num text-good">+{{ fmt(r.rec) }}</td>
                <td class="num text-bad">−{{ fmt(r.iss) }}</td>
                <td class="num">{{ r.adj ? fmt(r.adj) : '—' }}</td>
                <td class="num font-medium">{{ fmt(r.close) }}</td>
                <td class="num font-medium" :class="r.d >= 0 ? 'text-good' : 'text-bad'">{{ r.d >= 0 ? '+' : '' }}{{ fmt(r.p, 1) }}%</td>
                <td class="min-w-[180px] text-[13px]">{{ r.why }}</td>
                <td class="min-w-[220px] py-2 text-[13px]">
                  <template v-if="r.top.length"><div v-for="t in r.top" :key="t.i"><button class="text-left hover:underline" @click="openItem(t.i)">{{ t.n }}</button> <span class="text-ink-3 tabular-nums">{{ t.v >= 0 ? '+' : '' }}{{ fmt(t.v) }}</span></div></template>
                  <template v-else>—</template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <p class="hint mt-3">Up to 26 Oct: actual Oracle stock; earlier months are rebuilt backwards from weekly movements (PO receipts and consumption). “± Adjustments” = count differences, returns and anything the movements do not cover. Last row = latest on-hand upload. Transfers between our warehouses do not change the total. Quantities mix units — value compares better.</p>
    </section>

    <!-- capacity -->
    <section v-if="cap" id="fincap" class="card card-pad mb-6">
      <div class="flex flex-wrap items-baseline justify-between gap-3"><h2 class="text-[17px] font-semibold">Storage capacity</h2><span class="text-[13px] text-ink-3">Capacity file: {{ cap.label }}</span></div>
      <div class="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(cap.cap ? (cap.act / cap.cap) * 100 : 0, 1) }}%</p><p class="text-xs text-ink-2">Overall utilization</p></div>
        <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(cap.act) }} / {{ fmt(cap.cap) }}</p><p class="text-xs text-ink-2">Actual / capacity pallets</p></div>
        <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(cap.cap - cap.act) }}</p><p class="text-xs text-ink-2">Free pallets</p></div>
        <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ cap.notOk }} / {{ cap.n }}</p><p class="text-xs text-ink-2">Near full or full</p></div>
      </div>
      <div class="mt-6 grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div class="min-w-0">
          <h3 class="text-[15px] font-semibold">Utilization by warehouse</h3>
          <p class="hint mb-2">Click a warehouse to narrow the pages to it</p>
          <button v-for="p in cap.bars" :key="p.wh" class="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-center gap-3 rounded py-1 text-left text-[13px] hover:bg-raised" :class="whf && whf === p.org ? 'font-medium' : ''" @click="toggleWh(p.org)">
            <span class="truncate text-ink-2">{{ p.name }}</span>
            <span class="relative h-2.5 rounded-full bg-raised">
              <span class="absolute inset-y-0 left-0 rounded-full" :style="{ width: Math.min(100, p.u || 0) + '%', background: capColor(p.st) }" />
              <span class="absolute -inset-y-1 w-px bg-ink-3" :style="{ left: cap.th.warn + '%' }" />
              <span class="absolute -inset-y-1 w-px bg-ink-3" :style="{ left: cap.th.crit + '%' }" />
            </span>
            <span class="w-12 text-right font-medium tabular-nums">{{ fmt(p.u || 0, 1) }}%</span>
          </button>
          <div class="mt-2 flex flex-wrap gap-4 text-[13px] text-ink-2">
            <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" style="background: #84c6b2" />Available</span>
            <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-tan" />Near full ≥{{ cap.th.warn }}%</span>
            <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" style="background: #c2564a" />Full ≥{{ cap.th.crit }}%</span>
          </div>
        </div>
        <div class="min-w-0 overflow-x-auto">
          <table class="table">
            <thead><tr><th>Region</th><th>Warehouse</th><th class="num">Capacity</th><th class="num">Actual</th><th class="num">Free</th><th class="num">%</th><th>Status</th></tr></thead>
            <tbody>
              <tr v-for="p in cap.rows" :key="p.wh" class="cursor-pointer hover:bg-raised" @click="toggleWh(p.org)">
                <td class="text-[13px] text-ink-2">{{ p.region }}</td>
                <td class="font-medium">{{ p.name }}<span v-if="p.only" class="text-xs font-normal text-ink-3"> · capacity only</span></td>
                <td class="num">{{ fmt(p.cap) }}</td>
                <td class="num">{{ fmt(p.act) }}</td>
                <td class="num">{{ fmt(p.free) }}</td>
                <td class="num">{{ fmt(p.u, 1) }}</td>
                <td><span class="badge" :class="capTone(p.st)">{{ capText(p.st) }}</span></td>
              </tr>
              <tr class="font-medium"><td>Total</td><td /><td class="num">{{ fmt(cap.cap) }}</td><td class="num">{{ fmt(cap.act) }}</td><td class="num">{{ fmt(cap.cap - cap.act) }}</td><td class="num">{{ fmt(cap.cap ? (cap.act / cap.cap) * 100 : 0, 1) }}</td><td /></tr>
            </tbody>
          </table>
        </div>
      </div>
      <p class="hint mt-3">Near full from {{ cap.th.warn }}% · full from {{ cap.th.crit }}% · the capacity file is uploaded in Settings.</p>
    </section>
  </template>

  <!-- value detail (openVal) -->
  <Modal v-if="vd && vdData" :title="`${vdData.title} — ${vdData.whName}`" wide @close="vd = null">
    <p class="hint mb-4">Oracle on-hand of {{ vdData.V.date }} × cost file</p>
    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R(vdData.tot) }}</p><p class="text-xs text-ink-2">SAR</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ vdData.O.T ? fmt((vdData.tot / vdData.O.T) * 100, 1) : 0 }}%</p><p class="text-xs text-ink-2">of stock value</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(vdData.items) }}</p><p class="text-xs text-ink-2">items</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(vdData.X.length) }}</p><p class="text-xs text-ink-2">lines (item × warehouse)</p></div>
    </div>
    <p class="mb-4 text-[13px] text-ink-2"><span class="font-medium text-ink">How it is calculated: </span>{{ vdData.def }}</p>
    <div v-if="vdData.byR" class="mb-4">
      <h3 class="mb-1 text-[15px] font-semibold">By reason</h3>
      <Bar v-for="r in vdData.byR" :key="r[0]" :label="r[0]" :pct="vdData.tot ? (r[1] / vdData.tot) * 100 : 0" color="#6F665A" :value="`${R(r[1])} · ${vdData.tot ? fmt((r[1] / vdData.tot) * 100, 1) : 0}%`" />
    </div>
    <div v-if="vdData.byW.length" class="mb-4">
      <h3 class="mb-1 text-[15px] font-semibold">By warehouse</h3>
      <Bar v-for="r in vdData.byW" :key="r[0]" :label="whn(r[0])" :pct="vdData.tot ? (r[1] / vdData.tot) * 100 : 0" color="#D4B38B" :value="R(r[1])" />
    </div>
    <div class="mb-2 flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-[15px] font-semibold">Items and reasons</h3>
      <button class="btn btn-quiet btn-sm gap-2" @click="vdExport"><Download :size="14" :stroke-width="1.5" />Download detail</button>
    </div>
    <div class="overflow-x-auto">
      <table class="table">
        <thead><tr><th>Item</th><th v-if="!vd.w">Warehouse</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Value (SAR)</th><th>Reason and figures</th></tr></thead>
        <tbody>
          <tr v-for="x in vdData.X.slice(0, vdLim)" :key="x.r.w + x.r.i">
            <td class="py-2"><button class="text-left hover:underline" @click="vd = null; openItem(x.r.i)">{{ x.r.n }}</button><span class="code block">{{ x.r.i }}</span></td>
            <td v-if="!vd.w" class="text-[13px]">{{ whn(x.r.w) }}</td>
            <td class="num">{{ fmt(x.v / x.r.c, (x.v / x.r.c) % 1 ? 2 : 0) }} {{ x.r.u }}</td>
            <td class="num">{{ fmt(x.r.c, 2) }}</td>
            <td class="num font-medium">{{ R(x.v) }}</td>
            <td class="min-w-[220px] py-2 text-xs text-ink-2">{{ vdData.why(x.r) }}</td>
          </tr>
          <tr v-if="!vdData.X.length"><td colspan="6" class="text-ink-3">No value.</td></tr>
          <tr class="font-medium"><td :colspan="vd.w ? 3 : 4">Total</td><td class="num">{{ R(vdData.tot) }}</td><td /></tr>
        </tbody>
      </table>
    </div>
    <div v-if="vdData.X.length > vdLim" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="vdLim += 300">Show more ({{ fmt(vdData.X.length - vdLim) }})</button></div>
    <p v-if="vdData.nc.length" class="hint mt-3">Stocked items with no cost (not valued): {{ vdData.nc.join(', ') }}</p>
  </Modal>

  <!-- financial detail (finDrawer) -->
  <Modal v-if="fd && fdData" :title="fd.title" wide @close="fd = null">
    <p class="hint mb-4">Value = quantity × item cost<template v-if="fd.carry != null"> · carrying cost {{ fmt(fd.carry) }}%</template><template v-if="fd.tgt != null"> · target cut {{ fmt(fd.tgt) }}%</template></p>
    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ fmt(fdData.n) }}</p><p class="text-xs text-ink-2">items</p></div>
      <div class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R(fdData.tot) }}</p><p class="text-xs text-ink-2">{{ fdData.hasD ? 'value moved later (SAR)' : 'value (SAR)' }}</p></div>
      <div v-if="fdData.same" class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R(fdData.same) }}</p><p class="text-xs text-ink-2">not moved later — on time or earlier (SAR)</p></div>
      <div v-if="fdData.cs" class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R(fdData.cs) }}</p><p class="text-xs text-ink-2">carrying cost avoided (SAR)</p></div>
      <div v-if="fdData.cut" class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R(fdData.cut) }}</p><p class="text-xs text-ink-2">not delivered (SAR)</p></div>
      <div v-if="fd.tgt != null && fdData.tot" class="rounded-lg bg-raised p-3"><p class="text-lg font-medium tabular-nums">{{ R((fdData.tot * fd.tgt) / 100) }}</p><p class="text-xs text-ink-2">released at the target cut</p></div>
    </div>
    <button class="btn btn-quiet btn-sm mb-3 gap-2" @click="fdExport"><Download :size="14" :stroke-width="1.5" />Download Excel</button>
    <div class="overflow-x-auto">
      <table class="table">
        <thead>
          <tr><th>Item</th><th>PO</th><th class="num">Qty</th><th class="num">Value (SAR)</th><template v-if="fdData.hasD"><th class="num">Original date</th><th class="num">New date</th><th class="num">Days later</th><th class="num">Carrying avoided</th></template></tr>
        </thead>
        <tbody>
          <tr v-for="(x, j) in fdData.rows.slice(0, fdLim)" :key="j">
            <td class="py-2"><button class="text-left hover:underline" @click="fd = null; openItem(x.i)">{{ x.name }}</button><span class="code block">{{ x.i }}{{ x.wn ? ' · ' + x.wn : '' }}</span></td>
            <td class="code">{{ x.po || '—' }}</td>
            <td class="num">{{ fmt(Math.round(x.q)) }} <span class="text-xs text-ink-3">{{ x.u }}</span></td>
            <td class="num"><span v-if="x.cut" class="badge mr-1">not delivered</span>{{ R(x.v) }}</td>
            <template v-if="fdData.hasD"><td class="num">{{ x.orig || '—' }}</td><td class="num">{{ x.nd || '—' }}</td><td class="num">{{ x.k ? fmt(x.k) : '—' }}</td><td class="num">{{ x.cs ? R(x.cs) : '—' }}</td></template>
          </tr>
          <tr v-if="!fdData.rows.length"><td colspan="8" class="text-ink-3">No lines.</td></tr>
        </tbody>
      </table>
    </div>
    <div v-if="fdData.rows.length > fdLim" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="fdLim += 300">Show more ({{ fmt(fdData.rows.length - fdLim) }})</button></div>
  </Modal>
</template>
