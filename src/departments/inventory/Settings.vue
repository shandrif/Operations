<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { Download, Lock, Upload } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { readWorkbook } from './engine/sheets';
import { en, itemName } from './engine/labels';

// The artifact's "Settings" tab (renderSet). The daily Oracle reports and the discontinued list are uploaded on the
// Uploads screen; the weekly capacity, cost and dispatch-request files are uploaded here, as in the artifact.
const { engine, version } = useEngine();
const msg = ref<Record<string, string>>({});
const say = (k: string, m: string) => (msg.value = { ...msg.value, [k]: m });
const saved = (m: string) => (m === 'denied' ? 'You do not have edit rights' : (engine.value as any).savedTxt(m));

const S = computed(() => {
  version.value;
  const E: any = engine.value;
  if (!E) return null;
  const store = E.store;
  const th = E.TH();

  // POs closed / deleted in the project
  const still = (k: string) => (E.POCL as any[]).some((x) => E.pcKey(x.po, x.i, x.w) === k || E.did(String(x.po) + '|*|*') === k);
  const poClose = Object.entries(store.poClose || {}).map(([k, v]: [string, any]) => ({ k, ...v, name: v.i === '*' ? 'All lines' : itemName(E, E.itemName(v.i)), wn: v.w === '*' ? '—' : E.whn(v.w), still: still(k) }));

  // discontinued items
  const disc: any[] = E.discItems();

  // subinventories
  const seen: Record<string, Set<string>> = {};
  const U = store.up || {};
  Object.keys((U.oh && U.oh.subs) || {}).forEach((k) => {
    const [w, sub] = k.split('|');
    (seen[sub] = seen[sub] || new Set()).add(w);
  });
  ((store.exp && store.exp.rows) || []).forEach((r: any) => {
    if (r[7]) (seen[r[7]] = seen[r[7]] || new Set()).add(r[0]);
  });
  Object.entries(E.MAINSUB as Record<string, string>).forEach(([w, sub]) => (seen[sub] = seen[sub] || new Set()).add(w));
  const SW_: Record<string, string> = { SW101: 'Main WH', SW1012: 'Production Main WH', SW1011: 'Main WH-2', SW104: 'Al-Qassim WH', SW201: 'Jeddah WH', SW204: 'Madina WH', SW302: 'Alkhobar WH', SW401: 'Tabuk WH', SW503: 'Khamis Mushait WH' };
  Object.keys(E.SUBTAB).forEach((sub) => {
    if (seen[sub]) return;
    const w = sub.startsWith('SW1012') ? 'Production Main WH' : /^SW1011[456]/.test(sub) ? 'Main WH-2' : sub.startsWith('SW101') ? 'Main WH' : SW_[sub.slice(0, 5)] || '';
    seen[sub] = new Set([w]);
  });
  const MAINV = Object.values(E.MAINSUB);
  const subs = Object.entries(seen)
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([sub, ws]) => {
      const w = [...ws][0];
      const isMain = MAINV.includes(sub);
      const cur = (store.subMap || {})[sub] || '';
      const tb = E.SUBTAB[sub];
      const def = isMain || tb === 'main' || tb === 'rcv' || (!tb && /2$/.test(sub)) ? 'main' : tb === 'def' ? 'def' : !E.MAINSUB[w] ? 'main' : /3$/.test(sub) ? 'def' : 'slow';
      const rcv = (tb === 'rcv' || (!tb && /2$/.test(sub))) && !cur;
      return { sub, whs: [...ws].map((x) => E.whn(x)).join(', '), noMain: !E.MAINSUB[w], isMain, rcv, cur, auto: 'Auto: ' + en(E.SUBCL[def]) + (def === 'def' ? ' (expired for food)' : '') };
    });

  // food classification by category
  const ITEMS: any[] = E.ITEMS;
  const cats = [...new Set(ITEMS.map((a) => a.cat).filter(Boolean))].sort().map((c) => {
    const I_ = ITEMS.filter((a) => a.cat === c);
    return { c, name: E.catN(c), food: I_.filter(E.isFood).length, non: I_.filter((a) => !E.isFood(a)).length, man: I_.filter((a) => (store.foodOv || {})[a.i] != null).length };
  });

  // manual consumption adjustments
  const ovr = Object.values(store.ovr || {}).map((o: any) => {
    const a = E.IT[o.i];
    const cur = E.ovrOf(o.i);
    return {
      ...o,
      name: a ? itemName(E, a.n) : o.i,
      act: E.act60(o.i).d,
      sys: a && a.ovr ? a.rate0 : o.sys,
      adj: (cur || o).v,
      months: o.mode === 'm3' ? (E.planMs(o) as any[]).map((x) => x.m.slice(5) + '/' + x.m.slice(2, 4) + ': ' + fmt(x.q)).join(' · ') : '',
      active: !!cur,
    };
  });

  // decision and delivery-notice log (the artifact's CSV text)
  const q = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const done: any[] = Object.values(store.dec || {});
  const nt: any[] = Object.values(store.ntc || {});
  const log = ['type,item,name,decision/qty,note/date,by,at']
    .concat(
      [
        ...done.map((d) => ['decision', d.i, d.n, d.actEn, d.note, '', d.at]),
        ...nt.map((n) => ['notice', n.i, (E.IT[n.i] || {}).n || '', n.qty, n.date + ' PO ' + n.po + ' ' + n.w, n.by === 'pr' ? 'Procurement' : 'Warehouses', n.at]),
        ...Object.values(store.ovr || {}).map((o: any) => ['consumption_override', o.i, (E.IT[o.i] || {}).n || '', o.v + '/day (system ' + (o.sys == null ? '' : Math.round(o.sys * 10) / 10) + ')', o.why + (o.until ? ' until ' + o.until : ''), o.by, o.at]),
      ].map((r) => r.map(q).join(',')),
    )
    .join('\n');

  const capw = E.CAPW();
  const BT = E.BT;
  return {
    th, poClose, disc, withSt: disc.filter((x) => x.st > 0).length, withPo: disc.filter((x) => x.po > 0).length, subs, SUBCL: E.SUBCL, cats, foodN: ITEMS.filter(E.isFood).length, itemsN: ITEMS.length,
    shortRule: store.shortRule !== false, ovr, log, done: done.length, nt: nt.length,
    capLabel: capw.label || '', capN: (capw.rows || []).length, costN: store.cost ? Object.keys(store.cost).length : 0, reqN: store.req ? store.req.length : null,
    shares: Object.entries(E.BRW as Record<string, number>).map(([w, n]) => ({ w: E.whn(w), reg: en(E.REGN[E.REGW[w]]), n, note: E.BRD[w] ? en(E.BRD[w]) : '' })),
    prodName: E.whn('Production Main WH'),
    txRows: E.DATA.q.tx_rows, snap: E.DATA.snap, BT, acc: BT.A > 0 ? fmt((1 - BT.e / BT.A) * 100) + '%' : '—',
  };
});

const TL: [string, string][] = [
  ['cmin', 'Minimum cover — all items (days)'],
  ['cmax', 'Maximum cover — all items (days)'],
  ['apb', 'Approach alert before maximum (days)'],
  ['nw', 'New-item watch (days)'],
  ['dev', 'New-item allowed deviation (%)'],
  ['shH', '“Excess” share above (× due)'],
  ['shL', '“Needs feeding” share below (× due)'],
  ['res', 'Dispatch reserve (days of issues)'],
  ['warn', 'Near full from (%)'],
  ['crit', 'Full from (%)'],
  ['trl', 'In-transit older than (days) = received'],
];

// ---------- actions (the artifact's handlers) ----------
const busy = ref(false);
async function run(k: string, f: () => Promise<string | void>) {
  busy.value = true;
  try {
    const m = await f();
    if (m) say(k, m);
  } catch (e) {
    say(k, String((e as Error).message || e));
  } finally {
    busy.value = false;
    version.value++;
  }
}
const restorePo = (key: string) =>
  run('po', async () => {
    const E: any = engine.value;
    E.store.poClose = Object.assign({}, E.store.poClose);
    delete E.store.poClose[key];
    const m = await E.put('cfg/poclose', { m: E.store.poClose });
    if (m !== 'denied') E.refresh();
    return 'PO restored — ' + saved(m);
  });
const restoreDisc = (i: string) =>
  run('disc', async () => {
    const m = await (engine.value as any).unDisc(i);
    return 'Item restored — ' + saved(m);
  });
const setSub = (sub: string, v: string) =>
  run('sub', async () => {
    const E: any = engine.value;
    E.store.subMap = Object.assign({}, E.store.subMap);
    if (v) E.store.subMap[sub] = v;
    else delete E.store.subMap[sub];
    const m = await E.put('cfg/submap', { m: E.store.subMap });
    if (m === 'denied') return saved(m);
    E.refresh();
    return saved(m);
  });
const setShort = (on: boolean) =>
  run('short', async () => {
    const E: any = engine.value;
    E.store.shortRule = on;
    const m = await E.put('cfg/shortrule', { on });
    if (m === 'denied') {
      E.store.shortRule = !on;
      return saved(m);
    }
    E.computeAging();
    return saved(m);
  });

// weekly and other files
const fileOf = (e: Event) => {
  const t = e.target as HTMLInputElement;
  const f = t.files?.[0];
  t.value = '';
  return f;
};
const upCap = (e: Event) => {
  const f = fileOf(e);
  if (f)
    run('cap', async () => {
      const E: any = engine.value;
      const c = E.parseCap(await readWorkbook(f));
      if (!c) return 'Could not read';
      E.store.capw = c;
      const m = await E.put('cfg/capw', c);
      E.refresh();
      return saved(m);
    });
};
const upCost = (e: Event) => {
  const f = fileOf(e);
  if (f)
    run('cost', async () => {
      const E: any = engine.value;
      const R: any[] = E.rowsOf(await readWorkbook(f));
      E.need(R, ['item code', 'unit cost']);
      const m: Record<string, number> = {};
      R.forEach((r) => {
        const i = String(r['item code'] ?? '').trim(),
          c = +r['unit cost'];
        if (i && c > 0) m[i] = c;
      });
      E.store.cost = m;
      const mm = await E.putUp('cfg/cost', { m });
      E.saveLocal();
      E.refresh();
      return `Done: ${fmt(Object.keys(m).length)} items — ` + saved(mm);
    });
};
const upReq = (e: Event) => {
  const f = fileOf(e);
  if (f)
    run('req', async () => {
      const E: any = engine.value;
      const r = E.parseReq(await readWorkbook(f));
      if (!r || !r.length) return 'Missing columns';
      E.store.req = r;
      E.saveLocal();
      E.refresh();
      return `Done: ${r.length} lines`;
    });
};
const reqBack = () =>
  run('req', async () => {
    const E: any = engine.value;
    E.store.req = null;
    E.saveLocal();
    E.refresh();
  });

// exports
function exportDisc() {
  const E: any = engine.value;
  exportWorkbook(`Discontinued items ${E.SNAPD()}`, 'Discontinued items', [
    {
      name: 'Discontinued',
      rows: E.discItems(),
      columns: [
        { header: 'Item Code', value: (x: any) => x.i, width: 14 },
        { header: 'Item', value: (x: any) => x.n, width: 40 },
        { header: 'Reason', value: (x: any) => x.r, width: 30 },
        { header: 'Date', value: (x: any) => x.at },
        { header: 'Remaining stock', value: (x: any) => x.st, format: '#,##0.##' },
        { header: 'Open PO qty', value: (x: any) => x.po, format: '#,##0.##' },
      ],
    },
  ]);
}
function exportFood() {
  const E: any = engine.value;
  exportWorkbook(`Food classification ${E.SNAPD()}`, 'Food classification', [
    {
      name: 'Food classification',
      rows: E.ITEMS,
      columns: [
        { header: 'Item Code', value: (a: any) => a.i, width: 14 },
        { header: 'Item', value: (a: any) => a.n, width: 40 },
        { header: 'Category', value: (a: any) => a.cat },
        { header: 'Food', value: (a: any) => (E.isFood(a) ? 'Yes' : 'No') },
        { header: 'Set manually', value: (a: any) => ((E.store.foodOv || {})[a.i] != null ? 'Yes' : '') },
      ],
    },
  ]);
}
function downloadLog() {
  const blob = new Blob(['\ufeff' + (S.value?.log ?? '')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `decision_log_${(engine.value as any)?.SNAPD()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
const showAllSubs = ref(false);
</script>

<template>
  <p v-if="!S" class="text-ink-3">Loading…</p>
  <template v-else>
    <p class="mb-6 text-ink-2">The daily Oracle reports, supplier lead times, shelf life, sales and the discontinued list are uploaded in <RouterLink to="/d/inventory/upload" class="font-medium text-ink underline">Uploads</RouterLink>.</p>

    <!-- POs closed / deleted -->
    <section v-if="S.poClose.length" class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">POs closed or deleted in the project ({{ S.poClose.length }})</h2>
      <p class="hint mt-1">Excluded from every calculation. “Still open in Oracle” = it appears in the latest PO file — close it in Oracle.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>PO</th><th>Item</th><th>Warehouse</th><th>Action</th><th>Reason</th><th class="num">Date</th><th>In Oracle</th><th /></tr></thead>
          <tbody>
            <tr v-for="p in S.poClose" :key="p.k">
              <td class="code font-medium text-ink">{{ p.po }}</td>
              <td class="py-2">{{ p.name }}<span v-if="p.i !== '*'" class="code block">{{ p.i }}</span></td>
              <td class="text-[13px]">{{ p.wn }}</td>
              <td><span class="badge" :class="p.mode === 'delete' ? 'badge-bad' : 'badge-tan'">{{ p.mode === 'delete' ? 'Deleted' : 'Closed' }}</span></td>
              <td class="text-[13px]">{{ p.r || '' }}</td>
              <td class="num">{{ (p.at || '').slice(0, 10) }}</td>
              <td><span class="badge" :class="p.still ? 'badge-bad' : 'badge-good'">{{ p.still ? 'Still open in Oracle' : 'Not present' }}</span></td>
              <td><button class="btn btn-quiet btn-sm" :disabled="busy" @click="restorePo(p.k)">Restore</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="msg.po" class="mt-2 text-[13px] text-ink-2">{{ msg.po }}</p>
    </section>

    <!-- discontinued items -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Discontinued items ({{ fmt(S.disc.length) }})</h2>
        <button v-if="S.disc.length" class="btn btn-quiet btn-sm gap-2" @click="exportDisc"><Download :size="14" :stroke-width="1.5" />Export the list</button>
      </div>
      <p class="hint mt-1">A discontinued item appears in no calculation, alert, purchase request or dashboard. To discontinue: from its card, or upload a list of codes in Uploads. To restore: the Restore button.</p>
      <p v-if="S.withSt || S.withPo" class="notice mt-3 mb-0 bg-bad-soft text-bad">Note: {{ S.withSt }} discontinued items still hold stock and {{ S.withPo }} have open POs. Their tasks appear in the Action plan (act on stock / cancel PO) so they don’t become forgotten slow stock.</p>
      <div v-if="S.disc.length" class="mt-3 max-h-[480px] overflow-auto">
        <table class="table">
          <thead><tr><th>Item</th><th>Reason</th><th class="num">Date</th><th class="num">Remaining stock</th><th class="num">Open POs</th><th>PO cancellation</th><th /></tr></thead>
          <tbody>
            <tr v-for="x in S.disc" :key="x.i">
              <td class="py-2"><span class="block max-w-[280px] truncate font-medium">{{ x.n }}</span><span class="code">{{ x.i }}</span></td>
              <td class="text-[13px]">{{ x.r }}</td>
              <td class="num whitespace-nowrap">{{ x.at }}</td>
              <td class="num"><span v-if="x.st > 0" class="font-medium text-bad">{{ fmt(x.st) }}</span><span v-else>0</span> <span class="text-xs text-ink-3">{{ x.st > 0 ? x.u : '' }}</span></td>
              <td class="num" :class="x.po > 0 ? 'font-medium text-bad' : ''">{{ x.po > 0 ? fmt(x.po) : 0 }}</td>
              <td>
                <span v-if="x.cx && x.po > 0" class="badge badge-bad">Still open in Oracle</span>
                <span v-else-if="x.cx" class="badge badge-good">Recorded {{ (x.cx.at || '').slice(0, 10) }} · {{ (x.cx.lines || []).length }} lines</span>
                <span v-else-if="x.po > 0" class="badge badge-tan">Needed</span>
                <span v-else>—</span>
              </td>
              <td><button class="btn btn-quiet btn-sm" :disabled="busy" @click="restoreDisc(x.i)">Restore</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="msg.disc" class="mt-2 text-[13px] text-ink-2">{{ msg.disc }}</p>
    </section>

    <!-- weekly and other files -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Weekly and other files</h2>
      <div class="mt-3 divide-y divide-line">
        <div class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div class="min-w-0">
            <p class="font-medium">Capacity (weekly)</p>
            <p class="text-[13px] text-ink-2">{{ S.capLabel }} — {{ S.capN }} warehouses</p>
            <p v-if="msg.cap" class="text-[13px] text-ink-2">{{ msg.cap }}</p>
          </div>
          <label class="btn btn-quiet btn-sm cursor-pointer gap-2"><Upload :size="14" :stroke-width="1.5" />Upload capacity file<input type="file" accept=".xlsx,.xls,.csv" class="sr-only" :disabled="busy" @change="upCap" /></label>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div class="min-w-0">
            <p class="font-medium">Item unit cost (from Finance)</p>
            <p class="text-[13px] text-ink-2">{{ S.costN ? `Uploaded (${fmt(S.costN)} items)` : 'Not uploaded — needed for SAR values' }} · <span class="code">Item Code | Unit Cost</span></p>
            <p v-if="msg.cost" class="text-[13px] text-ink-2">{{ msg.cost }}</p>
          </div>
          <label class="btn btn-quiet btn-sm cursor-pointer gap-2"><Upload :size="14" :stroke-width="1.5" />Upload cost<input type="file" accept=".xlsx,.xls,.csv" class="sr-only" :disabled="busy" @change="upCost" /></label>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 py-3">
          <div class="min-w-0">
            <p class="font-medium">Dispatch requests</p>
            <p class="text-[13px] text-ink-2">{{ S.reqN != null ? `Uploaded (${S.reqN} lines) — kept on this device only` : 'Simulated data' }} · <span class="code">Request | Warehouse | Destination | Destination Type | Item Code | Qty</span></p>
            <p v-if="msg.req" class="text-[13px] text-ink-2">{{ msg.req }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button v-if="S.reqN != null" class="btn btn-quiet btn-sm" :disabled="busy" @click="reqBack">Back to simulation</button>
            <label class="btn btn-quiet btn-sm cursor-pointer gap-2"><Upload :size="14" :stroke-width="1.5" />Upload requests<input type="file" accept=".xlsx,.xls,.csv" class="sr-only" :disabled="busy" @change="upReq" /></label>
          </div>
        </div>
      </div>
    </section>

    <!-- food and expiry -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Food items and expiry <span class="font-normal text-ink-3">· {{ fmt(S.foodN) }} food of {{ fmt(S.itemsN) }}</span></h2>
        <button class="btn btn-quiet btn-sm gap-2" @click="exportFood"><Download :size="14" :stroke-width="1.5" />Export the classification</button>
      </div>
      <p class="hint mt-1">Expiry is tracked for food items only. Auto class: packaging (PK) and tools (SP) are non-food · raw materials (RM) and coffee (WP) are food · finished goods (FG) are food except mugs, umbrellas and bags · supplies (CN) are non-food except sugar and water. Any item can be reclassified from its card.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Category</th><th class="num">Food</th><th class="num">Non-food</th><th class="num">Set manually</th></tr></thead>
          <tbody>
            <tr v-for="c in S.cats" :key="c.c"><td>{{ c.c }} · {{ c.name }}</td><td class="num">{{ fmt(c.food) }}</td><td class="num">{{ fmt(c.non) }}</td><td class="num">{{ fmt(c.man) }}</td></tr>
          </tbody>
        </table>
      </div>
      <label class="mt-4 flex items-center gap-2 text-[14px]">
        <input type="checkbox" class="h-4 w-4 accent-ink" :checked="S.shortRule" :disabled="busy" @change="setShort(($event.target as HTMLInputElement).checked)" />
        Short shelf-life items (90 days or less): band by freshness
      </label>
      <p v-if="msg.short" class="mt-1 text-[13px] text-ink-2">{{ msg.short }}</p>
    </section>

    <!-- subinventories -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Subinventories ({{ S.subs.length }})</h2>
      <p class="hint mt-1">Usable = the main subinventory + Receiving (ending in 2) of each warehouse. Stage (staged for shipping) is not counted. Any other subinventory is non-usable: defective, expired for food (codes ending in 3, e.g. Spoilage), or slow/held. Change any code’s class here.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Subinventory</th><th>Warehouse</th><th>Class</th></tr></thead>
          <tbody>
            <tr v-for="s in showAllSubs ? S.subs : S.subs.slice(0, 40)" :key="s.sub">
              <td class="code">{{ s.sub }}</td>
              <td class="py-2 text-[13px]">{{ s.whs }}<span v-if="s.noMain" class="badge badge-tan ml-2">no defined main — counted in full</span></td>
              <td>
                <span v-if="s.isMain" class="badge badge-good">{{ en(S.SUBCL.main) }}</span>
                <span v-else-if="s.rcv" class="badge badge-good">Receiving — counted like Main</span>
                <select v-else class="input h-8 w-auto text-[13px]" :value="s.cur" :disabled="busy" :aria-label="'Class of ' + s.sub" @change="setSub(s.sub, ($event.target as HTMLSelectElement).value)">
                  <option value="">{{ s.auto }}</option>
                  <option v-for="c in ['def', 'exp', 'slow', 'main']" :key="c" :value="c">{{ en(S.SUBCL[c]) }}</option>
                </select>
              </td>
            </tr>
            <tr><td class="code">STAGE</td><td class="text-[13px]">All warehouses</td><td><span class="badge">{{ en(S.SUBCL.stg) }}</span></td></tr>
          </tbody>
        </table>
      </div>
      <div v-if="!showAllSubs && S.subs.length > 40" class="mt-3 text-center"><button class="btn btn-quiet btn-sm" @click="showAllSubs = true">Show more ({{ S.subs.length - 40 }})</button></div>
      <p v-if="msg.sub" class="mt-2 text-[13px] text-ink-2">{{ msg.sub }}</p>
    </section>

    <!-- thresholds (locked) -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Thresholds and rules</h2>
      <p class="hint mt-1">Team decisions: cover band for all items — minimum 30 days, maximum 90 days, and the reference buy qty lifts cover to 90 days. New item 60 days. “Excess” only above 90 days, “needs feeding” only below 30 days. Suggestions kept as they are: approach 15, fullness 85 / 95%, share limits 1.5 / 0.6, deviation 30%, dispatch reserve 0.</p>
      <p class="mt-3 flex items-center gap-2 text-[13px] text-ink-2"><Lock :size="14" :stroke-width="1.5" class="text-ink-3" />Locked for the test version — thresholds and rules stay fixed until testing ends; any change is logged and goes to V2.</p>
      <dl class="mt-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="[k, l] in TL" :key="k" class="flex items-center justify-between gap-3 border-b border-line py-2 text-[13px]">
          <dt class="text-ink-2">{{ l }}</dt>
          <dd class="font-medium tabular-nums">{{ S.th[k] }}</dd>
        </div>
      </dl>
    </section>

    <!-- due share -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Due share of each warehouse</h2>
      <p class="hint mt-1">Production feeds the factory, bakery and warehouses, so its share follows its actual consumption. The rest is split by the branches each warehouse serves, only among warehouses that issue the item. The annex counts with Main.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Warehouse</th><th>Region</th><th class="num">Branches</th><th>Note</th></tr></thead>
          <tbody>
            <tr v-for="r in S.shares" :key="r.w"><td>{{ r.w }}</td><td>{{ r.reg }}</td><td class="num">{{ r.n }}</td><td class="text-[13px] text-ink-2">{{ r.note }}</td></tr>
            <tr><td>{{ S.prodName }}</td><td>—</td><td class="num">—</td><td class="text-[13px] text-ink-2">by its own consumption</td></tr>
            <tr class="font-medium"><td>Total</td><td /><td class="num">110</td><td /></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- manual consumption adjustments -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Manual consumption adjustments ({{ S.ovr.length }})</h2>
      <div v-if="S.ovr.length" class="mt-3 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Item</th><th class="num">Actual daily (60 days)</th><th class="num">System daily</th><th class="num">Adjusted daily</th><th>Reason</th><th>By</th><th class="num">Until</th><th>Status</th></tr></thead>
          <tbody>
            <tr v-for="o in S.ovr" :key="o.i" class="cursor-pointer hover:bg-raised" @click="openItem(o.i)">
              <td class="py-2"><span class="block max-w-[260px] truncate font-medium">{{ o.name }}</span><span class="code">{{ o.i }}</span></td>
              <td class="num">{{ fmt(o.act, 1) }}</td>
              <td class="num">{{ fmt(o.sys, 1) }}</td>
              <td class="num"><span class="font-medium">{{ fmt(o.adj, 1) }}</span><span v-if="o.months" class="block text-xs text-ink-3">{{ o.months }}</span></td>
              <td class="text-[13px]">{{ o.why }}</td>
              <td class="text-[13px]">{{ o.by }}</td>
              <td class="num">{{ o.until || '—' }}</td>
              <td><span class="badge" :class="o.active ? 'badge-good' : ''">{{ o.active ? 'Active' : 'Expired' }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="mt-2 text-[13px] text-ink-2">No adjustments. Add one from the item card.</p>
    </section>

    <!-- prototype boundary -->
    <section class="card card-pad mb-6">
      <h2 class="text-[17px] font-semibold">Prototype boundary: real, simulated, manual, deferred</h2>
      <dl class="mt-3 divide-y divide-line text-[14px]">
        <div class="grid gap-1 py-3 sm:grid-cols-[140px_1fr]"><dt class="font-medium">Real</dt><dd class="text-ink-2">Oracle movements ({{ fmt(S.txRows) }}), stock and POs to {{ S.snap }}; the capacity file; status, forecast and share formulas.</dd></div>
        <div class="grid gap-1 py-3 sm:grid-cols-[140px_1fr]"><dt class="font-medium">Simulated</dt><dd class="text-ink-2">Daily movements update daily issues approximately (56-day moving average) and the last issue date; the “last 4 weeks ÷ previous” ratio and in-transit transfers stay from the base snapshot until a full rebuild. Dispatch requests are simulated until real ones are uploaded.</dd></div>
        <div class="grid gap-1 py-3 sm:grid-cols-[140px_1fr]"><dt class="font-medium">Manual</dt><dd class="text-ink-2">Uploading the daily files (movements, stock, POs, delivery plan) and the weekly capacity, delivery notices, the human estimate for new items, manual consumption adjustments, decisions.</dd></div>
        <div class="grid gap-1 py-3 sm:grid-cols-[140px_1fr]"><dt class="font-medium">Deferred</dt><dd class="text-ink-2">Live Oracle link; dispatch approval inside Oracle. Out of current scope by team decision: email, expiry.</dd></div>
        <div class="grid gap-1 py-3 sm:grid-cols-[140px_1fr]">
          <dt class="font-medium">Forecast</dt>
          <dd class="text-ink-2">Forecast issues = last 8-week average (new items: since launch), projected day by day with incoming dates. Backtest on {{ fmt(S.BT.n) }} items (last 4 weeks unseen by the forecast): 4-week consumption accuracy {{ S.acc }}. Other methods (median, weighted, 4 / 6 / 12 weeks, exponential smoothing) were tried and were not more accurate. It cannot foresee campaigns or seasons not visible in the data.</dd>
        </div>
      </dl>
    </section>

    <!-- log -->
    <section class="card card-pad mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-[17px] font-semibold">Decision and delivery-notice log <span class="font-normal text-ink-3">· {{ S.done }} / {{ S.nt }}</span></h2>
        <button class="btn btn-quiet btn-sm gap-2" @click="downloadLog"><Download :size="14" :stroke-width="1.5" />Download CSV</button>
      </div>
      <textarea class="input mt-3 h-48 w-full font-mono text-xs" readonly :value="S.log" aria-label="Decision log" />
    </section>
  </template>
</template>
