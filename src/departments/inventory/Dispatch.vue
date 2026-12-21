<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight, Download } from 'lucide-vue-next';
import { fmt } from '@/format';
import { exportWorkbook } from '@/excel';
import { openItem, useEngine } from './engine';
import { en, itemName } from './engine/labels';

// The artifact's Pre-dispatch check tab (renderDisp): the transfer requests (reqLines: uploaded in Settings, or the
// artifact's simulation) of one dispatching warehouse, checked against its stock with dispPlan.
const { engine, version } = useEngine();

const pick = ref<string | null>(null);
const open = ref<string | null>(null);

const SS: Record<string, { label: string; cls: string; bar: string }> = {
  ok: { label: 'Enough', cls: 'badge-good', bar: 'bg-good' },
  low: { label: 'Enough but drops below minimum', cls: 'badge-tan', bar: 'bg-tan' },
  short: { label: 'Not enough', cls: 'badge-bad', bar: 'bg-bad' },
};
const ORDER: Record<string, number> = { short: 0, low: 1, ok: 2 };

const view = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const reqs = E.reqLines();
  const nDocs = (w: string) => new Set(reqs.filter((r: any) => r.w === w).map((r: any) => r.doc)).size;
  const whs = [...new Set(reqs.map((r: any) => r.w))] as string[];
  let wh = pick.value;
  if (!wh || !whs.includes(wh)) wh = E.WHF && whs.includes(E.WHF) ? E.WHF : whs.slice().sort((x, y) => reqs.filter((r: any) => r.w === y).length - reqs.filter((r: any) => r.w === x).length)[0];
  const P = E.dispPlan(reqs, wh);
  const items = (P.items as any[]).sort((x, y) => ORDER[x.s] - ORDER[y.s] || y.req - x.req);
  const cnt: Record<string, number> = { ok: 0, low: 0, short: 0 };
  items.forEach((x) => cnt[x.s]++);
  const th = E.TH();
  return {
    wh: wh as string,
    whs: whs.map((w) => ({ w, name: E.whn(w) as string, n: nDocs(w) })),
    docs: wh ? nDocs(wh) : 0,
    items,
    cnt,
    uploaded: !!E.store.req,
    from: reqs[0] ? reqs[0].d : '',
    snap: E.SNAPD() as string,
    res: th.res as number,
    cmin: th.cmin as number,
  };
});

function setWh(w: string) {
  pick.value = w;
  open.value = null;
}
const keyOf = (x: any) => x.w + '|' + x.i;
const toggle = (x: any) => (open.value = open.value === keyOf(x) ? null : keyOf(x));
const covT = (c: number | null | undefined) => engine.value!.covT(c);
const dcn = (dc: string) => en(engine.value!.DCN[dc] ?? '');
const name = (x: any) => itemName(engine.value!, x.n);

// The artifact's explanation under a short or low item (dispDetail).
function why(x: any) {
  const E = engine.value!;
  const sh = Math.max(0, x.req - x.give);
  let s = x.s === 'short' ? `Short by ${fmt(sh)} ${x.u || ''}. ` : `After dispatch the warehouse cover drops to ${covT(x.acov)} days (below the ${E.TH().cmin}-day minimum). `;
  if (x.donors.length) s += 'Suggested feeding from: ' + x.donors.slice(0, 3).map((d: any) => `${E.whn(d[0])} (${fmt(d[1])})`).join(', ') + '. ';
  if (x.a && x.a.so) s += 'and the whole network is near stockout — ';
  s += x.route === 'pr' ? 'request from Procurement.' : 'request from the factory / producer.';
  return s;
}

async function downloadPlan() {
  const E = engine.value!;
  const v = view.value!;
  const rows = v.items.flatMap((x) => x.rs.map((r: any) => ({ x, r })));
  await exportWorkbook(`Dispatch plan ${v.wh}`, `Stock on ${v.snap}`, [
    {
      name: 'Dispatch plan',
      columns: [
        { header: 'Request', value: (o: any) => o.r.doc },
        { header: 'Warehouse', value: (o: any) => o.x.w },
        { header: 'Destination', value: (o: any) => o.r.dest },
        { header: 'Type', value: (o: any) => (E.DCN[o.r.dc] ? en(E.DCN[o.r.dc]) : o.r.dc) },
        { header: 'Item', value: (o: any) => o.x.i },
        { header: 'Name', value: (o: any) => o.x.n },
        { header: 'Requested', value: (o: any) => o.r.q },
        { header: 'Suggested', value: (o: any) => o.r.sug },
        { header: 'Typical', value: (o: any) => o.r.typ ?? '' },
        { header: 'Flag', value: (o: any) => (o.r.odd ? 'unusual' : '') },
      ],
      rows,
    },
  ]);
}
async function downloadShort() {
  const E = engine.value!;
  const v = view.value!;
  await exportWorkbook(`Dispatch shortages ${v.wh}`, `Stock on ${v.snap}`, [
    {
      name: 'Shortages',
      columns: [
        { header: 'Item', value: (x: any) => x.i },
        { header: 'Name', value: (x: any) => x.n },
        { header: 'Warehouse', value: (x: any) => x.w },
        { header: 'Requested', value: (x: any) => x.req },
        { header: 'Available', value: (x: any) => x.give },
        { header: 'Short', value: (x: any) => Math.max(0, x.req - x.give) },
        { header: 'Transfer source', value: (x: any) => x.donors.slice(0, 2).map((d: any) => E.whn(d[0]) + ':' + d[1]).join(' | ') },
        { header: 'Route', value: (x: any) => (x.route === 'pr' ? 'Procurement' : 'Factory / producer') },
      ],
      rows: v.items.filter((x) => x.s !== 'ok'),
    },
  ]);
}
</script>

<template>
  <template v-if="view">
    <p class="notice">
      <template v-if="view.uploaded">Requests uploaded by the team.</template>
      <template v-else>Simulation: requests use the quantities and destinations of real transfers from {{ view.from }}, treated as new requests against the {{ view.snap }} stock. Upload the real requests in Settings.</template>
    </p>

    <div class="mb-6 grid gap-4 lg:grid-cols-3">
      <section class="card card-pad">
        <h2 class="mb-3 text-[17px] font-semibold">Dispatching warehouse</h2>
        <div class="flex flex-wrap gap-2">
          <button v-for="w in view.whs" :key="w.w" class="btn btn-sm" :class="w.w === view.wh ? 'bg-ink text-white' : 'btn-quiet'" :aria-pressed="w.w === view.wh" @click="setWh(w.w)">
            {{ w.name }} <span class="tabular-nums opacity-70">· {{ w.n }}</span>
          </button>
        </div>
        <p class="mt-3 text-[13px] text-ink-2">
          {{ view.docs }} requests, {{ fmt(view.items.length) }} items. Suggested qty: if stock suffices all requests are filled; otherwise the available stock is shared across all requests in proportion to their quantities<template v-if="view.res">, keeping {{ view.res }} days of issues</template>.
        </p>
      </section>

      <section class="card card-pad">
        <h2 class="text-[17px] font-semibold">Item position after dispatch</h2>
        <p class="mt-2 text-[30px] leading-none font-medium tabular-nums">{{ fmt(view.items.length) }} <span class="text-base font-normal text-ink-2">items</span></p>
        <div class="my-3 flex h-2.5 overflow-hidden rounded-full bg-raised">
          <i v-for="k in ['ok', 'low', 'short']" :key="k" :class="SS[k].bar" :style="{ width: (view.cnt[k] / (view.items.length || 1)) * 100 + '%' }" />
        </div>
        <ul class="space-y-1 text-[13px]">
          <li v-for="k in ['ok', 'low', 'short']" :key="k" class="flex items-center gap-2">
            <i class="h-2.5 w-2.5 rounded-sm" :class="SS[k].bar" /><span class="flex-1 text-ink-2">{{ SS[k].label }}</span><span class="font-medium tabular-nums">{{ view.cnt[k] }}</span>
          </li>
        </ul>
      </section>

      <section class="card card-pad">
        <h2 class="mb-3 text-[17px] font-semibold">Dispatch plan</h2>
        <div class="flex flex-col gap-2">
          <button class="btn gap-2" :disabled="!view.items.length" @click="downloadPlan"><Download :size="16" :stroke-width="1.5" />Suggested dispatch plan</button>
          <button class="btn btn-quiet gap-2" :disabled="!view.items.length" @click="downloadShort"><Download :size="16" :stroke-width="1.5" />Shortages and feeding requests</button>
        </div>
        <p class="mt-3 text-[13px] text-ink-3">The plan is a suggestion; approval and the actual issue in Oracle are a human decision.</p>
      </section>
    </div>

    <section class="card min-w-0">
      <div class="border-b border-line px-5 py-4">
        <h2 class="text-[17px] font-semibold">Requested items <span class="font-normal text-ink-3">· {{ engine?.whn(view.wh) }}</span></h2>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item</th>
              <th class="num">Requests</th>
              <th class="num">Requested</th>
              <th class="num">Warehouse stock</th>
              <th class="num">Suggested</th>
              <th class="num">Stock after</th>
              <th class="num">Cover after (d)</th>
              <th class="num">Network cover (d)</th>
              <th>Position</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="x in view.items" :key="keyOf(x)">
              <tr class="cursor-pointer transition-colors hover:bg-raised/60" :aria-expanded="open === keyOf(x)" @click="toggle(x)">
                <td class="min-w-[240px]">
                  <div class="flex items-start gap-2">
                    <component :is="open === keyOf(x) ? ChevronDown : ChevronRight" :size="16" :stroke-width="1.5" class="mt-0.5 shrink-0 text-ink-3" />
                    <div>
                      <p>{{ name(x) }} <span v-if="x.rs.some((r: any) => r.odd)" class="badge badge-tan ml-1">unusual qty</span></p>
                      <p class="code">{{ x.i }}</p>
                    </div>
                  </div>
                </td>
                <td class="num">{{ x.rs.length }}</td>
                <td class="num">{{ fmt(x.req) }}</td>
                <td class="num">{{ fmt(x.st) }}</td>
                <td class="num font-medium">{{ fmt(x.give, x.give % 1 ? 2 : 0) }}</td>
                <td class="num">{{ fmt(x.after, x.after % 1 ? 2 : 0) }}</td>
                <td class="num">{{ covT(x.acov) }}</td>
                <td class="num">{{ x.a ? covT(x.a.covInc) : '—' }}</td>
                <td><span class="badge" :class="SS[x.s].cls">{{ SS[x.s].label }}</span></td>
              </tr>
              <tr v-if="open === keyOf(x)">
                <td colspan="9" class="bg-raised/40 py-4">
                  <div class="overflow-x-auto">
                    <table class="table">
                      <thead>
                        <tr><th>Request</th><th>Destination</th><th class="num">Requested</th><th class="num">Typical for this destination</th><th class="num">Suggested</th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="(r, j) in x.rs" :key="j">
                          <td class="code">{{ r.doc }}</td>
                          <td>{{ r.dest }} <span class="text-[13px] text-ink-3">· {{ dcn(r.dc) }}</span></td>
                          <td class="num">{{ fmt(r.q) }}</td>
                          <td class="num whitespace-nowrap">{{ r.typ == null ? '—' : fmt(r.typ, 1) }} <span v-if="r.odd" class="badge badge-tan ml-1">above 2× typical</span></td>
                          <td class="num font-medium">{{ fmt(r.sug, r.sug % 1 ? 2 : 0) }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p v-if="x.s !== 'ok'" class="mt-3 text-[13px]" :class="x.s === 'short' ? 'error mb-0' : 'rounded-lg bg-[#f2e5d2] px-4 py-3 text-tan-ink'">{{ why(x) }}</p>
                  <button class="btn btn-quiet btn-sm mt-3" @click.stop="openItem(x.i)">Item card</button>
                </td>
              </tr>
            </template>
            <tr v-if="!view.items.length"><td colspan="9" class="py-8 text-center text-ink-3">No requests</td></tr>
            <tr v-else class="font-medium">
              <td>Total</td>
              <td class="num">{{ fmt(view.items.reduce((s, x) => s + x.rs.length, 0)) }}</td>
              <td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td>
              <td>{{ view.cnt.short }} short</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>
