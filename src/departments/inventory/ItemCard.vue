<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { fmt, fmtMonth } from '@/format';
import Modal from '@/components/Modal.vue';
import { openItemCode, useEngine } from './engine';
import { en, itemName } from './engine/labels';
import StatusTags from './StatusTags.vue';

// The shared item card (artifact openItem): figures, reasons, forecast chart, manual consumption, new-item estimate,
// aging and lots, non-usable stock, discontinue, distribution across warehouses, incoming and delivery notices,
// recommended delivery schedule and the item decision. Every save is the artifact's own document.
const { engine, version } = useEngine();
const close = () => (openItemCode.value = null);
const bump = () => version.value++;

// Decisions the card offers (artifact acts); 3, 6 and 7 also go to the decision log for approval.
const ACTS = ['Purchase', 'Transfer between warehouses', 'Postpone / reduce PO', 'Clear / promotion', 'Keep monitoring', 'Data needs correction', 'Dispose', 'Return to supplier'];
const ACTS_AR = ['شراء', 'تحويل بين المستودعات', 'تأجيل / تخفيض أمر شراء', 'تصريف / عرض', 'استمرار المراقبة', 'البيانات تحتاج تصحيح', 'إتلاف', 'إرجاع للمورد'];
const NEEDFIN = [3, 6, 7];
const SS: Record<string, [string, string]> = { hi: ['Excess', 'badge-tan'], lo: ['Needs feeding', 'badge-bad'], ok: ['Healthy', 'badge-good'], na: ['—', ''] };
const bandBadge = (cls: string) => (cls === 't-exx' || cls === 't-exr' ? 'badge-bad' : cls === 't-exo' || cls === 't-exy' ? 'badge-tan' : cls === 't-exs' ? 'badge-good' : '');

const item = computed(() => {
  version.value;
  const E = engine.value;
  const code = openItemCode.value;
  if (!E || !code) return null;
  return E.IT[code] ?? null;
});

const C = computed(() => {
  version.value;
  const E = engine.value;
  const a = item.value;
  if (!E || !a) return null;
  const th = E.TH(), p = a.pj, im = E.RI[a.i], q = E.oq(a), hd = E.hDev(a);
  const u = a.u || '';
  const S0 = E.SNAPD() as string;
  const reasons: string[] = [];
  if (a.so) reasons.push(a.out && !(a.incQ > 0) ? 'Stock is out in every warehouse with nothing incoming.' : `Stock + incoming covers only ${E.covT(a.covInc)} days, below the ${a.tso}-day minimum.`);
  if (p.pso) reasons.push(`Forecast: with confirmed incoming only, the item runs out around ${E.addD(S0, p.so1)} (in ${p.so1} days).`);
  if (a.ov) reasons.push(a.ov === 'slowinc' ? 'Incoming to an item whose issues are falling or stopped.' : `Stock + incoming covers ${E.covT(a.covInc)} days, ${a.ov === 'near' ? 'approaching' : 'above'} the ${a.tov}-day maximum. Excess ≈ ${fmt(E.excessQ(a))} ${u}.`);
  if (a.isA) reasons.push(a.stag ? `Not issued from any warehouse for ${E.dsmT(a)}${a.dsm != null ? ' days' : ''}.` : `Last 4 weeks of issues = ${a.rat} of the previous average.`);
  if (im) reasons.push(`Unbalanced spread: needs feeding at ${E.J(im.lo.map((o: any) => o.w))}, excess at ${E.J(im.hi.map((o: any) => o.w))}.`);
  if (!reasons.length) reasons.push('Within limits now and per the forecast.');
  const sugg: string[] = [];
  if (im) sugg.push('Transfer first: ' + im.pairs.map((x: any) => `${E.whn(x[0])} to ${E.whn(x[1])}: ${fmt(x[2])}`).join(' · '));
  if (a.so || p.pso) sugg.push(q ? `Review a purchase of ~${fmt(q)} ${u} (to lift cover to the ${E.tgOf(a.i)}-day maximum).` : 'Confirm the incoming date with Procurement.');
  if (a.ov && a.poQ > 0) sugg.push('Review postponing or reducing the open POs, or enter the actual delivery notice below.');
  if (a.isA && !a.poQ) sugg.push('Stop new orders and review clearing through branches.');

  const si = E.supInfo(a);
  const P = (E.autoPR() as any[]).find((x) => x.a.i === a.i);
  const facts: { v: string; l: string; bad?: boolean }[] = [
    { v: fmt(+a.st || 0), l: 'Stock, all warehouses' },
    { v: a.abc || '—', l: `ABC class · ${a.mv ?? 0}/16 issuing weeks${a.turn != null && a.turn < 99 ? ` · ${fmt(a.turn, 1)} turns/yr` : ''}` },
    { v: E.useT(a.fw), l: E.useL('الاستهلاك المتوقع', 'forecast use') },
    { v: E.useT(E.act60(a.i, a._wh).d), l: `${E.useL('الاستهلاك الفعلي', 'actual use')} (last 60 days, Oracle)` },
    { v: a.incQ > 0 ? fmt(a.incQ) : '0', l: 'Confirmed incoming (plan / notice + transfers)' },
    si.def
      ? { v: fmt(si.lt), l: 'Default lead time (days) — supplier not classified yet' }
      : { v: si.lt ? `${fmt(si.lt)} + ${fmt(si.sf)}` : '—', l: `Lead time + safety days · ${E.supTypeT(si.t)} · item limits: min ${fmt(E.thSo(a.i))} · max ${fmt(E.thOv(a.i))} days` },
  ];
  if (P && P.ob) facts.push({ v: P.late ? 'Now (late)' : P.ob, l: 'Order-by date', bad: !!P.late });
  facts.push(
    { v: fmt((a.poQ || 0) - (a.poC || 0)), l: 'Open POs with no delivery plan — not in cover' },
    { v: E.covT(a.covInc), l: 'Cover + incoming (d)' },
    { v: p.so1 != null ? E.addD(S0, p.so1) : '—', l: 'Forecast stockout (confirmed)' },
    { v: a.acc == null ? '—' : `${fmt(a.acc * 100)}%`, l: 'Item forecast accuracy (4-wk test)' },
  );
  const projNote = `Forecast issues = last 8-week average${a.isNew ? ' (new item: since launch)' : ''}; last 4 weeks ${fmt(a.tr, 1)} per day. In 30 / 60 / 90 days: cover ${E.covT(p.c30)} / ${E.covT(p.c60)} / ${E.covT(p.c90)} days.${p.unc > 0 ? ` PO quantities without a confirmed date: ${fmt(p.unc)} (in the tan line only).` : ''}`;

  // New item
  const newItem = a.isNew
    ? { dsl: a.dsl, nw: th.nw, act: E.actD(a), hd, over: hd != null && Math.abs(hd) * 100 > th.dev, twin: E.NMAP[a.i] && E.NMAP[a.i].flag !== 'notwin' ? E.NMAP[a.i] : null }
    : null;

  // Aging and lots
  let aging: any = null;
  if (a.ag) {
    const Sx = Math.max(1, +a.st || 0);
    const segs = (a.ag.b as number[]).map((v, k) => ({ l: en(E.AGB[k][2]), v, c: E.AGC[k], t: E.AGT[k] })).concat([{ l: en(E.AG_OLD), v: a.ag.old, c: E.AGC[6], t: E.AGT[6] }]).filter((x) => x.v > 0).map((x) => ({ ...x, pct: (x.v / Sx) * 100 }));
    const lots = (E.lotsOf(a) as any[]).map((x) => {
      const s = E.EXS(x);
      return { ...x, band: s[1], cls: bandBadge(s[2]), fresh: E.freshT(x), srcN: en(E.SRCN[x.src]) };
    });
    const fo = (E.store.foodOv || {})[a.i];
    aging = {
      has: (+a.st || 0) > 0, segs, avg: E.agT(a.ag), o90: a.ag.o90, old: a.ag.old, lots,
      cls: E.isFood(a) ? 'Food item — expiry tracked' : E.isDated(a) ? 'Dated item (production and expiry dates) — expiry and freshness tracked' : 'Non-food — expiry tracked only when it has an expiry date',
      manual: fo != null,
      whs: (a.lines as any[]).map((l) => ({ w: l.w, n: E.whn(l.w) })),
    };
  }
  // Non-usable stock
  const nuRows: { w: string; sub: string; cls: string; tone: string; exp?: string; q: number }[] = [];
  (a.lines as any[]).filter((l) => l.nu).forEach((l) => Object.entries(l.nu.subs || {}).forEach(([sub, qq]) => {
    const c = E.subClass(l.w, sub, a.i);
    nuRows.push({ w: E.whn(l.w), sub, cls: en(E.SUBCL[c]), tone: c === 'def' || c === 'exp' ? 'badge-bad' : c === 'stg' ? '' : 'badge-tan', q: +(qq as number) });
  }));
  (E.nuLots(a) as any[]).forEach((x) => nuRows.push({ w: E.whn(x.w), sub: `${x.sub} · ${x.lot}`, cls: en(E.SUBCL[x.cls]), tone: 'badge-bad', exp: x.exp, q: x.q }));

  // Distribution across warehouses
  const share = ((a.share || []) as any[]).map((o) => {
    let note = '';
    if (o.w === 'Main WH' && (a.lines as any[]).some((l) => l.w === 'Main WH-2')) note = '+annex';
    if (E.BRW[o.w]) note += `${note ? ' · ' : ''}${E.BRW[o.w]} br.${E.BRD[o.w] ? ` (${en(E.BRD[o.w])})` : ''}`;
    else if (o.w === 'Production Main WH') note += `${note ? ' · ' : ''}by own use`;
    return { w: E.whn(o.w), note, total: o.st + o.inc, ash: o.ash * 100, tsh: o.tsh == null ? null : o.tsh * 100, rate: o.rate, cov: E.covT(o.cov), s: SS[o.s] || SS.na };
  });
  const transfer = im ? im.pairs.map((x: any) => ({ from: E.whn(x[0]), to: E.whn(x[1]), q: x[2] })) : null;

  // Incoming
  const tr = ((a.inc ? a.inc.tr : []) as any[]).map((x) => ({ from: E.whn(x[0]), to: E.whn(x[3]), q: x[1], d: x[2], ok: E.trOk(x) }));
  const po = ((a.inc ? a.inc.po : []) as any[]).map((x) => {
    const n = E.ntcOf(x[4], a.i, x[0]);
    const pq = E.poq(x[0], a.i, x[4]);
    return { po: x[0], q: +x[1] || 0, sup: x[2], d: x[3], w: x[4], to: E.whn(x[4]), dq: a.dq && a.dq.includes(x[0]), n, ord: pq ? pq[0] : null, rec: pq ? pq[1] : null, late: n ? 0 : E.lateD(x[3]) };
  });

  // Recommended delivery schedule
  const R = E.recPlan(a);
  const rec = R ? { R, cmin: th.cmin, cmax: th.cmax, mid: Math.round((th.cmin + th.cmax) / 2), cost: E.costOf(a.i), rows: (R.tr || []).map((t: any) => ({ ...t, parts: t.parts.map((pp: any) => ({ po: pp[0], w: E.whn(pp[1]), q: pp[2] })) })) } : null;

  const d = E.decOf(a);
  const sup = E.supOf(a.i);
  return {
    a, E, name: itemName(E, a.n), u, sup, tier: E.tier(E.pts(a)), facts, reasons, sugg, projNote, newItem, aging, nuRows, share, transfer,
    dueHead: E.store.basis === 'br' ? 'Due share (branches / production)' : 'Due share (by issues)', useLabel: E.useL('الاستهلاك', 'use') as string,
    tr, po, rec, d, covT: E.covT,
  };
});

// ---------- forecast chart (artifact project / projChart) ----------
const chart = computed(() => {
  const c = C.value;
  if (!c) return null;
  const a = c.a, p = a.pj;
  const W = 640, Hh = 200, L = 48, B = 26, Tp = 10;
  const mx = Math.max(1, ...p.s2, ...p.s1, a.fw * a.tov * 1.05);
  const X = (d: number) => L + ((W - L - 8) * d) / p.H;
  const Y = (v: number) => Tp + (Hh - Tp - B) * (1 - v / mx);
  const path = (s: number[]) => s.map((v, d) => (d ? 'L' : 'M') + X(d).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
  const yS = p.fr * a.tso, yO = p.fr * a.tov;
  return {
    W, Hh, L, Tp, B, mx,
    grid: [0, 1, 2, 3, 4].map((k) => ({ y: Y((mx * k) / 4), v: fmt((mx * k) / 4) })),
    xt: [0, 30, 60, 90, 120, 180, 240, 300].filter((d) => d <= p.H).map((d) => ({ x: X(d), d })),
    bands: p.fr > 0 ? { o: yO <= mx ? { y: Y(yO), h: Math.max(0, Y(yO) - Tp) } : null, s: { y: Y(yS), h: Math.max(0, Y(0) - Y(yS)) } } : null,
    arr: (a.arr as any[]).filter((e) => e.d <= p.H && e.q > 0).map((e) => ({ x: X(e.d), c: !!e.c })),
    s1: path(p.s1), s2: path(p.s2), tso: a.tso, tov: a.tov,
  };
});

// ---------- small confirm / ask dialog (artifact uiAsk) ----------
const ask = ref<{ msg: string; text: boolean; value: string; done: (v: string | boolean | null) => void } | null>(null);
const uiAsk = (msg: string, text = false) => new Promise<string | boolean | null>((done) => (ask.value = { msg, text, value: '', done }));
function answer(ok: boolean) {
  const x = ask.value;
  if (!x) return;
  if (ok && x.text && !x.value.trim()) return;
  ask.value = null;
  x.done(ok ? (x.text ? x.value.trim() : true) : null);
}

// ---------- form state, reset when the card opens another item ----------
const msg = reactive<Record<string, string>>({});
const busy = ref(false);
const ov = reactive({ mode: 'd', v: '', unit: 'd', until: '', why: '', by: '', months: [] as { m: string; q: string; ph: string }[] });
const hf = ref('');
const lot = reactive({ w: '', n: '', e: '', q: '' });
const disc = ref('');
const dec = reactive({ a: '', note: '' });
const ntc = reactive<Record<string, { q: string; d: string; by: string }>>({});

function initForms() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const o = E.store.ovr && E.store.ovr[a.i];
  const isM = !!o && o.mode === 'm3';
  const S0 = E.SNAPD() as string;
  const sys = a.ovr ? a.rate0 : a.rate;
  const plan = isM ? (E.planMs(o) as any[]) : [];
  Object.assign(ov, {
    mode: isM ? 'm3' : 'd',
    v: o && !isM ? String(o.input ?? o.v) : '',
    unit: o && !isM ? o.unit || 'd' : 'd',
    until: o && !isM ? o.until || '' : '',
    why: o ? o.why || '' : '',
    by: o ? o.by || '' : '',
    months: [...Array(12).keys()].map((k) => {
      const m = E.mAdd(S0.slice(0, 7), k);
      const x = plan.find((z) => z.m === m);
      return { m, q: x ? String(x.q) : '', ph: sys == null ? '' : fmt(Math.round(sys * E.mDays(m))) };
    }),
  });
  hf.value = String(E.hfOf(a.i) || '');
  Object.assign(lot, { w: a.lines[0]?.w ?? '', n: '', e: '', q: '' });
  const d = E.decOf(a);
  dec.a = d ? String(d.a) : '';
  dec.note = d ? d.note || '' : '';
  for (const k of Object.keys(ntc)) delete ntc[k];
  for (const p of c.po) ntc[p.po + '|' + p.w] = { q: p.n ? String(p.n.qty) : '', d: p.n ? p.n.date : '', by: p.n && p.n.by === 'wh' ? 'wh' : 'pr' };
}
watch(openItemCode, () => {
  for (const k of Object.keys(msg)) delete msg[k];
  disc.value = '';
  initForms();
}, { immediate: true });
watch(() => engine.value, () => initForms());

async function run(fn: () => Promise<void>) {
  busy.value = true;
  try {
    await fn();
  } finally {
    busy.value = false;
    bump();
  }
}

// Manual consumption (artifact ovrHTML save / remove).
const ovr = computed(() => {
  version.value;
  const c = C.value;
  if (!c) return null;
  const { E, a } = c;
  const o = E.store.ovr && E.store.ovr[a.i];
  const act = E.ovrOf(a.i);
  const sys = a.ovr ? a.rate0 : a.rate;
  const A60 = E.act60(a.i);
  const isM = !!o && o.mode === 'm3';
  let proj: any = null;
  if (isM && act) {
    const P = E.planProj(a, o, false), P2 = E.planProj(a, o, true);
    const S0 = E.SNAPD();
    proj = {
      rows: (P.rows as any[]).map((r, k) => {
        const r2 = P2.rows[k] || {};
        const x = (E.planMs(o) as any[]).find((z) => z.m === r.m);
        const days = E.mDays(r.m);
        const pq = x ? +x.q : Math.round((o.sys || 0) * days);
        return { m: r.m, first: r.m === S0.slice(0, 7), sys: !x, pq, act: Math.round(A60.d * days), perDay: pq / days, start: Math.max(0, r.start), end: r.end, end2: r2.end, inc: r2.inc };
      }),
      v: act.v, out: P.out, date: P.date, out2: P2.out, date2: P2.date, S0,
    };
  }
  return { o, act, sys, A60, isM, proj };
});
async function saveOvr() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const why = ov.why.trim(), by = ov.by.trim();
  const sys = a.ovr ? a.rate0 : a.rate;
  let r: any;
  if (ov.mode === 'm3') {
    const months = ov.months.filter((x) => x.q !== '').map((x) => ({ m: x.m, q: +x.q }));
    if (months.some((x) => !(x.q >= 0))) return (msg.ov = 'Enter valid quantities');
    if (!months.length) return (msg.ov = 'Enter at least one month');
    if (!why || !by) return (msg.ov = 'Reason and responsible name are required');
    r = { i: a.i, mode: 'm3', months, unit: 'm', why, by, until: E.mEnd(months[months.length - 1].m), sys, at: new Date().toISOString() };
    const v0 = E.planAvg(r, E.SNAPD());
    r.v = v0 == null ? 0 : Math.round(v0 * 1000) / 1000;
  } else {
    const v = ov.v;
    if (v === '' || !(+v >= 0)) return (msg.ov = 'Enter a valid quantity');
    if (!why || !by) return (msg.ov = 'Reason and responsible name are required');
    const daily = ov.unit === 'm' ? +v / 30 : ov.unit === 'w' ? +v / 7 : +v;
    r = { i: a.i, v: Math.round(daily * 1000) / 1000, input: +v, unit: ov.unit, why, by, until: ov.until || '', sys, at: new Date().toISOString() };
  }
  await run(async () => {
    E.store.ovr[a.i] = r;
    const m = await E.put('ovr/' + E.did(a.i), r);
    E.refresh();
    initForms();
    msg.ov = E.savedTxt(m);
  });
}
async function delOvr() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  await run(async () => {
    delete E.store.ovr[a.i];
    await E.del('ovr/' + E.did(a.i));
    E.refresh();
    initForms();
  });
}

// Human estimate for a new item.
async function saveHf() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const v = +hf.value;
  await run(async () => {
    if (v > 0) E.store.hf[a.i] = v;
    else delete E.store.hf[a.i];
    const m = v > 0 ? await E.put('hf/' + E.did(a.i), { v }) : (await E.del('hf/' + E.did(a.i)), 'local');
    E.refresh();
    msg.hf = E.savedTxt(m);
  });
}

// Food / non-food class and manual lots.
async function toggleFood() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  await run(async () => {
    E.store.foodOv = Object.assign({}, E.store.foodOv);
    const nv = !E.isFood(a);
    if (nv === E.autoFood(a)) delete E.store.foodOv[a.i];
    else E.store.foodOv[a.i] = nv;
    const m = await E.put('cfg/foodov', { m: E.store.foodOv });
    if (m === 'denied') return;
    E.computeAging();
  });
}
async function addLot() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const q = +lot.q;
  if (!lot.e || !(q > 0)) return (msg.lot = 'Enter date and quantity');
  await run(async () => {
    const id = E.did(a.i + '|' + lot.w + '|' + (lot.n.trim() || lot.e) + '|' + Date.now());
    const r = { id, i: a.i, w: lot.w, lot: lot.n.trim(), exp: lot.e, q, at: E.nowISO() };
    E.store.expm[id] = r;
    const m = await E.put('expm/' + id, r);
    if (m === 'denied') {
      delete E.store.expm[id];
      return;
    }
    E.computeAging();
    Object.assign(lot, { n: '', e: '', q: '' });
    msg.lot = E.savedTxt(m);
  });
}
async function delLot(id: string) {
  const E = engine.value;
  if (!E) return;
  await run(async () => {
    delete E.store.expm[id];
    await E.del('expm/' + id);
    E.computeAging();
  });
}

// Discontinue.
async function discontinue() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const r = disc.value.trim();
  if (!r) return (msg.disc = 'Write the reason');
  if (!(await uiAsk('Discontinue this item and remove it from the whole project? It can be restored from Settings.'))) return;
  close();
  await run(async () => {
    await E.setDisc([a.i], r);
  });
}

// Delivery notices and PO line closing.
async function saveNotice(p: { po: string; w: string }) {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const f = ntc[p.po + '|' + p.w];
  const k = E.nKey(p.w, a.i, p.po);
  await run(async () => {
    let m = 'local';
    if (f.q !== '' && +f.q >= 0 && f.d) {
      const r = { w: p.w, i: a.i, po: p.po, qty: +f.q, date: f.d, by: f.by, at: new Date().toISOString() };
      E.store.ntc[k] = r;
      m = await E.put('ntc/' + k, r);
    } else {
      delete E.store.ntc[k];
      await E.del('ntc/' + k);
    }
    E.refresh();
    initForms();
    msg.ntc = E.savedTxt(m);
  });
}
async function closePo(md: 'close' | 'delete' | 'closeall', p: { po: string; w: string; q: number }) {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  const lbl = md === 'delete' ? 'Delete' : md === 'closeall' ? 'Close the whole PO' : 'Close';
  const r = await uiAsk(`${lbl} — PO ${p.po}: reason? (e.g. fully delivered, cancelled by supplier, entered by mistake). It leaves every calculation and is flagged while still open in Oracle.`, true);
  if (!r) return;
  await run(async () => {
    E.store.poClose = Object.assign({}, E.store.poClose);
    const k = md === 'closeall' ? E.did(String(p.po) + '|*|*') : E.pcKey(p.po, a.i, p.w);
    E.store.poClose[k] = { po: p.po, i: md === 'closeall' ? '*' : a.i, w: md === 'closeall' ? '*' : p.w, mode: md === 'delete' ? 'delete' : 'close', r, q: p.q || 0, by: E.ROLE || '', at: E.nowISO() };
    const m = await E.put('cfg/poclose', { m: E.store.poClose });
    if (m === 'denied') return;
    E.refresh();
    initForms();
    msg.ntc = (md === 'delete' ? 'PO line deleted from the project — ' : 'PO closed in the project — ') + E.savedTxt(m) + ' · Close it in Oracle as well.';
  });
}

// Recommended delivery schedule → delivery plan for Warehouse approval.
async function sendRec() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  await run(async () => {
    const m = await E.applyRec(a);
    E.refresh();
    msg.rec = m;
  });
}

// Item decision.
async function saveDecision() {
  const c = C.value;
  if (!c) return;
  const { E, a } = c;
  if (dec.a === '') return (msg.dec = 'Choose a decision first');
  const v = +dec.a;
  await run(async () => {
    const rec = { i: a.i, n: a.n, a: v, act: ACTS_AR[v], actEn: ACTS[v], note: dec.note.trim(), st: E.ST[E.stOf(a)][0], at: new Date().toISOString(), snap: E.SNAPD() };
    E.store.dec[E.did('I:' + a.i)] = rec;
    const m = await E.put('dec/' + E.did('I:' + a.i), rec);
    let extra = '';
    if (NEEDFIN.includes(v)) {
      const r = { id: 'act:' + a.i + ':' + Date.now(), type: 'act', src: 'wh', i: a.i, actName: ACTS[v], qty: +a.st || 0, st: 'wh', hist: [[E.ROLE || 'wh', 'proposed ' + ACTS[v], rec.note, E.nowISO()]], at: E.nowISO() };
      await E.wfSave(r);
      extra = ' · Added to the decision log — record the approval reference when issued.';
    }
    E.refresh();
    msg.dec = E.savedTxt(m) + extra;
  });
}
</script>

<template>
  <Modal v-if="openItemCode && !C" title="Item" @close="close">
    <p class="text-ink-2">Item <span class="code">{{ openItemCode }}</span> is not in the current calculations (on hold, discontinued or not monitored).</p>
  </Modal>
  <Modal v-if="C" :title="C.name" wide @close="close">
    <!-- Header -->
    <div class="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-2">
      <span class="code">{{ C.a.i }}</span>
      <span v-if="C.u">{{ C.u }}</span>
      <span v-if="C.sup">Supplier: {{ C.sup }}</span>
      <span class="badge">{{ C.tier }}</span>
      <StatusTags :item="C.a" />
    </div>

    <!-- Figures -->
    <div class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      <div v-for="f in C.facts" :key="f.l" class="rounded-lg bg-raised/60 p-3">
        <div class="text-lg leading-tight font-medium tabular-nums" :class="f.bad ? 'text-bad' : ''">{{ f.v }}</div>
        <div class="mt-1 text-xs text-ink-2">{{ f.l }}</div>
      </div>
    </div>

    <ul class="mb-3 list-disc space-y-1 pl-5 text-sm">
      <li v-for="r in C.reasons" :key="r">{{ r }}</li>
    </ul>
    <div v-if="C.sugg.length" class="notice">
      <p class="mb-1 font-medium">Suggestion (human decision)</p>
      <ul class="list-disc space-y-1 pl-5"><li v-for="s in C.sugg" :key="s">{{ s }}</li></ul>
    </div>

    <!-- Stock forecast -->
    <section v-if="chart" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-3 font-semibold">Stock forecast</h3>
      <svg :viewBox="`0 0 ${chart.W} ${chart.Hh}`" class="block w-full" role="img" aria-label="Stock forecast">
        <g v-for="g in chart.grid" :key="g.y">
          <line :x1="chart.L" :x2="chart.W - 8" :y1="g.y" :y2="g.y" stroke="currentColor" class="text-line" />
          <text :x="chart.L - 6" :y="g.y + 4" text-anchor="end" font-size="10" class="fill-ink-3">{{ g.v }}</text>
        </g>
        <text v-for="t in chart.xt" :key="t.d" :x="t.x" :y="chart.Hh - 8" text-anchor="middle" font-size="10" class="fill-ink-3">{{ t.d }}</text>
        <template v-if="chart.bands">
          <template v-if="chart.bands.o">
            <rect :x="chart.L" :y="chart.Tp" :width="chart.W - 8 - chart.L" :height="chart.bands.o.h" class="fill-tan" opacity=".1" />
            <line :x1="chart.L" :x2="chart.W - 8" :y1="chart.bands.o.y" :y2="chart.bands.o.y" class="stroke-tan-ink" stroke-dasharray="6 4" stroke-width="1.5" />
            <text :x="chart.W - 10" :y="chart.bands.o.y - 4" text-anchor="end" font-size="10" font-weight="600" class="fill-tan-ink">Above maximum ({{ chart.tov }} d)</text>
          </template>
          <rect :x="chart.L" :y="chart.bands.s.y" :width="chart.W - 8 - chart.L" :height="chart.bands.s.h" class="fill-bad" opacity=".08" />
          <line :x1="chart.L" :x2="chart.W - 8" :y1="chart.bands.s.y" :y2="chart.bands.s.y" class="stroke-bad" stroke-dasharray="6 4" stroke-width="1.5" />
          <text :x="chart.W - 10" :y="chart.bands.s.y - 4" text-anchor="end" font-size="10" font-weight="600" class="fill-bad">Below minimum ({{ chart.tso }} d)</text>
        </template>
        <line v-for="(e, j) in chart.arr" :key="j" :x1="e.x" :x2="e.x" :y1="chart.Tp" :y2="chart.Hh - chart.B" :class="e.c ? 'stroke-good' : 'stroke-tan'" stroke-dasharray="3 3" />
        <path :d="chart.s2" fill="none" class="stroke-tan" stroke-width="2" />
        <path :d="chart.s1" fill="none" class="stroke-good" stroke-width="2.4" />
      </svg>
      <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-4 bg-good" />With confirmed incoming only (notice / transfer)</span>
        <span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-4 bg-tan" />With all pending PO quantities</span>
        <span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-4 bg-bad" />Minimum {{ chart.tso }} d</span>
        <span class="flex items-center gap-1.5"><i class="inline-block h-0.5 w-4 bg-tan-ink" />Maximum {{ chart.tov }} d</span>
        <span class="text-ink-3">Horizontal axis: days from today</span>
      </div>
      <p class="mt-2 text-[13px] text-ink-3">{{ C.projNote }}</p>
    </section>

    <!-- Manual consumption -->
    <section v-if="ovr" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-2 font-semibold">Manual consumption adjustment</h3>
      <p class="mb-1 text-[13px] text-ink-3">Actual use = real Oracle issues from {{ ovr.A60.from }} to {{ ovr.A60.to }} (all warehouses) ÷ 60, for comparison only; it does not change the cover.</p>
      <p class="mb-3 text-[13px] text-ink-3">Use it when a consumption change is known but not yet in the data (campaign, season, branch closure, recipe change, substitute item). It replaces the item’s daily issues in every calculation (status, forecast, reference qty, delivery plan) and is split across warehouses in the system’s proportions.</p>
      <div class="mb-3 inline-flex rounded-lg border border-line-strong p-0.5 text-[13px]">
        <button class="rounded-md px-3 py-1" :class="ov.mode !== 'm3' ? 'bg-raised font-medium' : 'text-ink-2'" @click="ov.mode = 'd'">Fixed rate</button>
        <button class="rounded-md px-3 py-1" :class="ov.mode === 'm3' ? 'bg-raised font-medium' : 'text-ink-2'" @click="ov.mode = 'm3'">Monthly plan (up to 12 months)</button>
      </div>
      <div class="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div class="rounded-lg bg-good-soft/60 p-3"><div class="font-medium tabular-nums">{{ fmt(ovr.A60.d, 1) }}</div><div class="text-xs text-ink-2">Actual daily use — last 60 days average</div></div>
        <div class="rounded-lg bg-good-soft/60 p-3"><div class="font-medium tabular-nums">{{ fmt(Math.round(ovr.A60.m)) }}</div><div class="text-xs text-ink-2">Actual monthly use (30 days) · 60-day total {{ fmt(Math.round(ovr.A60.q)) }}</div></div>
        <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.sys == null ? '—' : fmt(ovr.sys, 1) }}</div><div class="text-xs text-ink-2">System daily issues</div></div>
        <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.sys == null ? '—' : fmt(ovr.sys * 30) }}</div><div class="text-xs text-ink-2">System monthly issues (30 days)</div></div>
        <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.act ? fmt(+ovr.act.v, 1) : '—' }}</div><div class="text-xs text-ink-2">Adjusted daily (in use)</div></div>
        <div v-if="ovr.o && !ovr.act && ovr.o.until" class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.o.until }}</div><div class="text-xs text-ink-2">Adjustment expired</div></div>
      </div>
      <template v-if="ov.mode === 'm3'">
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          <label v-for="m in ov.months" :key="m.m" class="flex flex-col gap-1 text-[13px]">
            <span class="font-medium">{{ fmtMonth(m.m) }}</span>
            <input v-model="m.q" type="number" min="0" step="any" class="input h-8" :placeholder="m.ph" />
          </label>
        </div>
        <p class="hint mt-2">Enter the expected quantity only for the months you need (up to 12) in the item’s unit. The plan ends at the last filled month; an empty month inside it uses system issues (the grey number).</p>
      </template>
      <div v-else class="flex flex-wrap items-end gap-2">
        <label class="flex flex-col gap-1 text-[13px]"><span class="label">Consumption</span><input v-model="ov.v" type="number" min="0" step="any" class="input h-8 w-32" /></label>
        <select v-model="ov.unit" class="input h-8 w-auto" aria-label="Unit">
          <option value="d">per day</option>
          <option value="w">per week</option>
          <option value="m">per month</option>
        </select>
        <label class="flex flex-col gap-1 text-[13px]"><span class="label">Valid until</span><input v-model="ov.until" type="date" class="input h-8 w-auto" /></label>
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <input v-model="ov.why" class="input h-8 min-w-[200px] flex-1" placeholder="Reason (required)" aria-label="Reason" />
        <input v-model="ov.by" class="input h-8 w-44" placeholder="Responsible name (required)" aria-label="Responsible name" />
        <button class="btn btn-sm" :disabled="busy" @click="saveOvr">{{ ovr.o ? 'Update adjustment' : 'Save adjustment' }}</button>
        <button v-if="ovr.o" class="btn btn-quiet btn-sm" :disabled="busy" @click="delOvr">Remove and return to system issues</button>
        <span v-if="msg.ov" class="text-[13px] text-ink-2">{{ msg.ov }}</span>
      </div>
      <template v-if="ovr.proj">
        <div class="mt-4 overflow-x-auto">
          <table class="table">
            <thead><tr><th>Month</th><th class="num">Expected use</th><th class="num">Actual (60-day avg)</th><th class="num">Per day</th><th class="num">Stock at start</th><th class="num">Stock at end</th><th class="num">With POs: end of month</th></tr></thead>
            <tbody>
              <tr v-for="r in ovr.proj.rows" :key="r.m">
                <td class="py-2"><div class="font-medium">{{ fmtMonth(r.m) }}</div><div v-if="r.first" class="text-xs text-ink-3">from {{ ovr.proj.S0 }}</div><div v-if="r.sys" class="text-xs text-ink-3">system issues</div></td>
                <td class="num">{{ fmt(r.pq) }}</td>
                <td class="num">{{ fmt(r.act) }}</td>
                <td class="num">{{ fmt(r.perDay, 1) }}</td>
                <td class="num">{{ fmt(r.start) }}</td>
                <td class="num" :class="r.end < 0 ? 'font-medium text-bad' : ''">{{ r.end < 0 ? 'Out' : fmt(r.end) }}</td>
                <td class="num" :class="r.end2 < 0 ? 'font-medium text-bad' : ''">
                  {{ r.end2 == null ? '—' : r.end2 < 0 ? 'Out' : fmt(r.end2) }}
                  <div v-if="r.inc" class="text-xs text-ink-3">+{{ fmt(r.inc) }} incoming</div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ fmt(ovr.proj.v, 1) }}</div><div class="text-xs text-ink-2">Average daily use used by the model</div></div>
          <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.proj.out == null ? 'Over 2 years' : fmt(ovr.proj.out) + ' days' }}</div><div class="text-xs text-ink-2">Cover from stock<template v-if="ovr.proj.date"> · to {{ ovr.proj.date }}</template></div></div>
          <div class="rounded-lg bg-raised/60 p-3"><div class="font-medium tabular-nums">{{ ovr.proj.out2 == null ? 'Over 2 years' : fmt(ovr.proj.out2) + ' days' }}</div><div class="text-xs text-ink-2">Cover with confirmed POs<template v-if="ovr.proj.date2"> · to {{ ovr.proj.date2 }}</template></div></div>
        </div>
        <p class="hint mt-2">After the last planned month the calculation continues at the last month’s rate. POs count on their expected arrival date only.</p>
      </template>
      <p v-if="ovr.o" class="hint mt-2">Last change: {{ ovr.o.by }} — {{ (ovr.o.at || '').slice(0, 10) }} — {{ ovr.o.why }}<template v-if="ovr.isM"> — monthly plan to {{ ovr.o.until }}</template></p>
    </section>

    <!-- New item -->
    <section v-if="C.newItem" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-2 font-semibold">New item — actual vs human estimate</h3>
      <div class="flex flex-wrap items-end gap-2">
        <span class="text-sm">Day {{ C.newItem.dsl }} of {{ C.newItem.nw }}. Actual daily issues since launch: <span class="font-medium tabular-nums">{{ fmt(C.newItem.act, 1) }}</span></span>
        <label class="flex flex-col gap-1"><span class="label">Human estimate (qty / month)</span><input v-model="hf" type="number" class="input h-8 w-36" /></label>
        <button class="btn btn-quiet btn-sm" :disabled="busy" @click="saveHf">Save</button>
        <span v-if="msg.hf" class="text-[13px] text-ink-2">{{ msg.hf }}</span>
      </div>
      <p v-if="C.newItem.hd != null" class="mt-3 text-sm" :class="C.newItem.over ? 'error' : 'text-ink-2'">
        Actual is {{ fmt(Math.abs(C.newItem.hd) * 100) }}% {{ C.newItem.hd > 0 ? 'above' : 'below' }} the human estimate —
        {{ C.newItem.over ? (C.newItem.hd > 0 ? 'stockout risk: review the next quantity.' : 'overstock risk: reduce the next order.') : 'within the limit.' }}
      </p>
      <p v-if="C.newItem.twin" class="hint mt-2">Twin reference: {{ (C.newItem.twin.cands || []).join(', ') }} — deviation {{ C.newItem.twin.dev > 0 ? '+' : '' }}{{ fmt((C.newItem.twin.dev || 0) * 100) }}%</p>
    </section>

    <!-- Aging and expiry -->
    <section v-if="C.aging" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-3 font-semibold">Aging and expiry</h3>
      <template v-if="C.aging.has">
        <div class="flex h-7 w-full overflow-hidden rounded-md">
          <div v-for="s in C.aging.segs" :key="s.l" class="h-full truncate px-1.5 text-[11px] leading-7" :style="{ width: s.pct + '%', background: s.c, color: s.t }" :title="`${s.l}: ${fmt(s.v)}`">{{ s.pct >= 10 ? s.l : '' }}</div>
        </div>
        <p class="mt-2 text-[13px] text-ink-2">
          Average stock age: <span class="font-medium text-ink">{{ C.aging.avg }}</span> days · over 90 days: <span class="font-medium text-ink">{{ fmt(C.aging.o90 * 100) }}%</span>
          <template v-if="C.aging.old > 0"> · opening stock before 2026: <span class="font-medium text-ink">{{ fmt(C.aging.old) }}</span></template>
        </p>
      </template>
      <p v-else class="text-[13px] text-ink-3">No stock</p>
      <div v-if="C.aging.lots.length" class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Warehouse</th><th>Lot</th><th class="num">Expiry</th><th class="num">Days</th><th class="num">Freshness</th><th class="num">Qty</th><th class="num">Left at expiry</th><th>Source</th><th /></tr></thead>
          <tbody>
            <tr v-for="x in C.aging.lots" :key="x.id || x.w + x.lot + x.exp">
              <td class="whitespace-nowrap">{{ C.E.whn(x.w) }}</td>
              <td class="code">{{ x.lot }}</td>
              <td class="num"><span class="badge" :class="x.cls" :title="x.band">{{ x.exp }}</span></td>
              <td class="num">{{ fmt(x.dl) }}</td>
              <td class="num">{{ x.fresh }}</td>
              <td class="num">{{ fmt(x.q) }}</td>
              <td class="num"><span v-if="x.risk > 0" class="font-medium text-bad">{{ fmt(x.risk) }}<template v-if="x.loss"> · {{ fmt(x.loss) }} SAR</template></span><template v-else>0</template></td>
              <td class="text-[13px] text-ink-3">{{ x.srcN }}</td>
              <td><button v-if="x.src === 'man'" class="text-[13px] text-bad hover:underline" :disabled="busy" @click="delLot(x.id)">Delete</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="mt-2 text-[13px] text-ink-3">No expiry dates for this item. Add a lot manually or upload the expiry report / shelf life in Settings.</p>
      <p class="mt-3 text-[13px] text-ink-2">
        Class: <span class="font-medium text-ink">{{ C.aging.cls }}</span><template v-if="C.aging.manual"> · set manually</template>
        <button class="ml-2 text-good hover:text-ink" :disabled="busy" @click="toggleFood">Change class</button>
      </p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <select v-model="lot.w" class="input h-8 w-auto" aria-label="Warehouse">
          <option v-for="w in C.aging.whs" :key="w.w" :value="w.w">{{ w.n }}</option>
        </select>
        <input v-model="lot.n" class="input h-8 w-28" placeholder="Lot no." aria-label="Lot number" />
        <input v-model="lot.e" type="date" class="input h-8 w-auto" aria-label="Expiry date" />
        <input v-model="lot.q" type="number" class="input h-8 w-24" placeholder="Qty" aria-label="Quantity" />
        <button class="btn btn-quiet btn-sm" :disabled="busy" @click="addLot">Add lot</button>
        <span v-if="msg.lot" class="text-[13px] text-ink-2">{{ msg.lot }}</span>
      </div>
    </section>

    <!-- Non-usable stock -->
    <section v-if="C.nuRows.length" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-1 font-semibold">Non-usable stock (non-main subinventories)</h3>
      <p class="mb-3 text-[13px] text-ink-3">Not in usable stock or cover. Stage (staged for shipping) is excluded entirely.</p>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Warehouse</th><th>Subinventory</th><th>Class</th><th class="num">Qty</th></tr></thead>
          <tbody>
            <tr v-for="(r, j) in C.nuRows" :key="j">
              <td>{{ r.w }}</td>
              <td class="code">{{ r.sub }}</td>
              <td><span class="badge" :class="r.tone">{{ r.cls }}</span> <span v-if="r.exp" class="text-[13px] text-ink-3">{{ r.exp }}</span></td>
              <td class="num">{{ fmt(r.q) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Distribution -->
    <section class="border-t border-line pt-5 mt-5">
      <h3 class="mb-3 font-semibold">Quantity across warehouses (reference)</h3>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Warehouse</th><th class="num">Stock + incoming</th><th class="num">Actual share</th><th class="num">{{ C.dueHead }}</th><th class="num">{{ C.useLabel }}</th><th class="num">Cover (d)</th><th>Status</th></tr></thead>
          <tbody>
            <tr v-for="o in C.share" :key="o.w">
              <td class="py-2"><div>{{ o.w }}</div><div v-if="o.note" class="text-xs text-ink-3">{{ o.note }}</div></td>
              <td class="num">{{ fmt(o.total) }}</td>
              <td class="num whitespace-nowrap"><span class="mr-2 inline-block h-1.5 w-12 overflow-hidden rounded-full bg-raised align-middle"><span class="block h-full bg-tan" :style="{ width: Math.min(100, o.ash) + '%' }" /></span>{{ fmt(o.ash) }}%</td>
              <td class="num">{{ o.tsh == null ? '—' : fmt(o.tsh) + '%' }}</td>
              <td class="num">{{ fmt(o.rate, 1) }}</td>
              <td class="num">{{ o.cov }}</td>
              <td><span class="badge" :class="o.s[1]">{{ o.s[0] }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="C.transfer" class="notice mt-3">
        Suggested transfer:
        <template v-for="(t, j) in C.transfer" :key="j">{{ j ? ' · ' : '' }}{{ t.from }} to {{ t.to }}: <span class="font-medium">{{ fmt(t.q) }}</span> {{ C.u }}</template>
      </p>
    </section>

    <!-- Incoming -->
    <section class="border-t border-line pt-5 mt-5">
      <h3 class="mb-3 font-semibold">Incoming and delivery notices</h3>
      <p v-if="!C.tr.length && !C.po.length" class="text-[13px] text-ink-3">Nothing incoming</p>
      <template v-else>
        <div class="overflow-x-auto">
          <table class="table">
            <thead><tr><th>Source</th><th>To</th><th class="num">PO ordered qty</th><th class="num">Received</th><th class="num">Pending qty</th><th class="num">System date</th><th>Delivery notice (qty / date / by)</th></tr></thead>
            <tbody>
              <tr v-for="(x, j) in C.tr" :key="'t' + j">
                <td>Transfer from {{ x.from }}</td>
                <td>{{ x.to }}</td>
                <td class="num">—</td>
                <td class="num">—</td>
                <td class="num">{{ fmt(x.q) }}</td>
                <td class="num whitespace-nowrap">{{ x.d }}<div v-if="!x.ok" class="text-xs text-ink-3">counted as received</div></td>
                <td class="text-[13px] text-ink-3">Internal transfer</td>
              </tr>
              <tr v-for="p in C.po" :key="p.po + p.w">
                <td class="py-2">
                  <div>PO <span class="code text-ink">{{ p.po }}</span> <span v-if="p.dq" class="badge badge-bad">Check data</span></div>
                  <div class="text-xs text-ink-3">{{ p.sup }}</div>
                </td>
                <td>{{ p.to }}</td>
                <td class="num">{{ p.ord != null ? fmt(p.ord) : '—' }}</td>
                <td class="num whitespace-nowrap">{{ p.rec != null ? fmt(p.rec) : '—' }}<span v-if="p.ord > 0" class="text-ink-3"> ({{ fmt((p.rec / p.ord) * 100) }}%)</span></td>
                <td class="num">{{ fmt(p.q) }}</td>
                <td class="num whitespace-nowrap">
                  {{ p.d || '—' }}
                  <div v-if="p.n"><span class="badge badge-good">Updated by notice</span></div>
                  <div v-else-if="p.late > 0" class="text-xs text-ink-3">{{ p.late }} days late</div>
                </td>
                <td class="min-w-[300px]">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <input v-model="ntc[p.po + '|' + p.w].q" type="number" min="0" step="any" class="input h-8 w-20" placeholder="Qty" aria-label="Notice quantity" />
                    <input v-model="ntc[p.po + '|' + p.w].d" type="date" class="input h-8 w-auto" aria-label="Notice date" />
                    <select v-model="ntc[p.po + '|' + p.w].by" class="input h-8 w-auto" aria-label="Notice by">
                      <option value="pr">Procurement</option>
                      <option value="wh">Warehouses</option>
                    </select>
                    <button class="btn btn-quiet btn-sm" :disabled="busy" @click="saveNotice(p)">{{ p.n ? 'Update' : 'Save' }}</button>
                  </div>
                  <div class="mt-1.5 flex flex-wrap gap-3 text-[13px]">
                    <button class="text-ink-2 hover:text-ink" :disabled="busy" @click="closePo('close', p)">Close line</button>
                    <button class="text-ink-2 hover:text-bad" :disabled="busy" @click="closePo('delete', p)">Delete line</button>
                    <button class="text-ink-2 hover:text-ink" :disabled="busy" @click="closePo('closeall', p)">Close the whole PO</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-[13px] text-ink-3">A delivery notice replaces the pending quantity in the calculation. Leave the quantity empty and save to remove the notice.</p>
        <p v-if="msg.ntc" class="mt-1 text-[13px] text-ink-2">{{ msg.ntc }}</p>
      </template>
    </section>

    <!-- Recommended delivery schedule -->
    <section v-if="C.rec" class="border-t border-line pt-5 mt-5">
      <h3 class="mb-2 font-semibold">Recommended delivery schedule</h3>
      <p v-if="!C.rec.R.r" class="error">No issues for this item — the pending {{ fmt(C.rec.R.pend) }} {{ C.u }} is not needed now. Review cancelling or postponing the PO.</p>
      <template v-else>
        <p class="mb-3 text-[13px] text-ink-3">
          The pending PO quantity is split into drops that arrive when cover falls to the {{ C.rec.cmin }}-day minimum and lift it to the {{ C.rec.cmax }}-day maximum
          (or {{ C.rec.mid }} days when the warehouse is near full — suggested). Forecast issues {{ fmt(C.rec.R.r, 1) }} per day.
        </p>
        <div class="overflow-x-auto">
          <table class="table">
            <thead><tr><th class="num">#</th><th class="num">Suggested date</th><th class="num">Qty</th><th>From PO</th><th class="num">Cover after arrival (d)</th></tr></thead>
            <tbody>
              <tr v-for="(t, j) in C.rec.rows" :key="j">
                <td class="num">{{ Number(j) + 1 }}</td>
                <td class="num whitespace-nowrap">{{ t.date }} <span v-if="t.near" class="badge badge-tan">Near-full WH</span></td>
                <td class="num whitespace-nowrap"><span class="font-medium">{{ fmt(t.q) }}</span> {{ C.u }}</td>
                <td class="py-2"><div v-for="(pp, k) in t.parts" :key="k"><span class="code">{{ pp.po }}</span> to {{ pp.w }}: {{ fmt(pp.q) }}</div></td>
                <td class="num">{{ fmt(t.cov) }}</td>
              </tr>
              <tr v-if="C.rec.R.left > 0">
                <td />
                <td colspan="4" class="py-2">
                  <span class="badge badge-tan">Not needed within 12 months</span>
                  {{ fmt(C.rec.R.left) }} {{ C.u }} — suggest reducing or cancelling with the supplier<template v-if="C.rec.cost"> (≈ {{ fmt(C.rec.R.left * C.rec.cost) }} SAR)</template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-[13px] text-ink-3">
          Peak cover if everything pending arrives now: {{ C.covT(C.rec.R.peakNow) }} days; with the suggested plan: {{ C.covT(C.rec.R.peakRec) }} days.
          {{ C.rec.R.peakRec <= C.rec.cmax ? 'With this plan the item never exceeds the maximum.' : 'Current stock alone is above the maximum; the plan stops it growing but cannot bring it down.' }}
        </p>
        <p class="mt-1 text-[13px] text-ink-3">The overstock status stays per the team rule (stock + all incoming) even after approving the plan, because the rule does not consider arrival dates.</p>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <button class="btn btn-sm" :disabled="busy" @click="sendRec">Send as delivery plan for Warehouse approval</button>
          <span class="text-[13px] text-ink-3">Sent to Warehouses with the system analysis; it enters the calculations only after approval.</span>
          <span v-if="msg.rec" class="text-[13px] text-ink-2">{{ msg.rec }}</span>
        </div>
      </template>
    </section>

    <!-- Decision -->
    <section class="border-t border-line pt-5 mt-5">
      <h3 class="mb-3 font-semibold">Decision</h3>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="dec.a" class="input h-8 w-auto" aria-label="Decision">
          <option value="">Choose…</option>
          <option v-for="(x, j) in ACTS" :key="j" :value="String(j)">{{ x }}</option>
        </select>
        <input v-model="dec.note" class="input h-8 min-w-[220px] flex-1" placeholder="Reason, owner, closing date" aria-label="Decision note" />
        <button class="btn btn-sm" :disabled="busy" @click="saveDecision">Save decision</button>
      </div>
      <p v-if="msg.dec || C.d" class="mt-2 text-[13px] text-ink-2">{{ msg.dec || `Saved ${(C.d.at || '').slice(0, 10)}` }}</p>
    </section>

    <!-- Discontinue -->
    <section class="border-t border-line pt-5 mt-5">
      <h3 class="mb-1 font-semibold">Discontinued item?</h3>
      <p class="mb-3 text-[13px] text-ink-3">If the item is discontinued, it is removed from all calculations, alerts, purchase requests and dashboards. It stays in the discontinued items list in Settings and can be restored.</p>
      <div class="flex flex-wrap items-center gap-2">
        <input v-model="disc" class="input h-8 min-w-[200px] flex-1" placeholder="Reason (required)" aria-label="Discontinue reason" />
        <button class="btn btn-danger btn-sm" :disabled="busy" @click="discontinue">Discontinue and remove from the project</button>
        <span v-if="msg.disc" class="text-[13px] text-bad">{{ msg.disc }}</span>
      </div>
    </section>
  </Modal>

  <Modal v-if="ask" title="Confirm" @close="answer(false)">
    <p class="mb-3 text-sm">{{ ask.msg }}</p>
    <input v-if="ask.text" v-model="ask.value" class="input" placeholder="Type here" aria-label="Reason" @keydown.enter="answer(true)" />
    <div class="mt-4 flex justify-end gap-2">
      <button class="btn btn-quiet btn-sm" @click="answer(false)">Cancel</button>
      <button class="btn btn-sm" :disabled="ask.text && !ask.value.trim()" @click="answer(true)">Confirm</button>
    </div>
  </Modal>
</template>
