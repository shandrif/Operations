<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-vue-next';
import { fmt } from '@/format';
import Modal from '@/components/Modal.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';
import { readWorkbook } from './engine/sheets';
import StatusTags from './StatusTags.vue';

// The artifact's "Campaigns & seasons" tab (renderCamp, campForm, bindCampForm): events that consume items on top of
// normal use, the items they affect, and new items under watch. Documents in the `camp` collection.
const { engine, version, refresh } = useEngine();
// put() answers 'shared' when the API saved it; 'local' means the save failed (the engine keeps it in memory only).
const NOT_SAVED = 'Could not save for the team. Check your connection and try again.';
const tab = ref<'ev' | 'imp' | 'new'>((engine.value as any)?.CPV.tab ?? 'ev');

const useLabel = (s: string) => (engine.value?.USEU === 'm' ? 'Monthly ' : 'Daily ') + s;
const useNum = (r: number | null | undefined) => (r == null || !engine.value ? '—' : fmt(engine.value.useV(r), engine.value.USEU === 'm' ? 0 : 1));
const covNum = (c: number | null | undefined) => (c === Infinity ? '∞' : c == null ? '—' : fmt(c, 1));
const TYPE_TONE: Record<string, string> = { camp: 'badge-tan', season: 'badge-good', newf: '', newb: '' };

const view = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const C: any[] = E.campAll();
  const live = C.filter((c) => E.campState(c) !== 'done');
  const NW: any[] = E.scopeItems().filter((a: any) => a.isNew).sort((x: any, y: any) => (x.dsl ?? 0) - (y.dsl ?? 0));
  const SH: any[] = E.campShort();
  const events = C.map((c) => {
    const L = (c.lines || []).map((ln: any) => ({ ln, ...E.campLine(c, ln) }));
    return { c, st: E.campState(c), L, short: L.filter((x: any) => x.short > 0).length };
  });
  const agg: Record<string, any> = {};
  live.forEach((c) =>
    (c.lines || []).forEach((ln: any) => {
      const x = E.campLine(c, ln);
      const o = (agg[ln.i] = agg[ln.i] || { i: ln.i, a: x.a, ev: [], extra: 0, short: 0 });
      o.ev.push(c.name);
      o.extra += x.extra;
      o.short = Math.max(o.short, x.short);
    }),
  );
  const affected = Object.values(agg).sort((x: any, y: any) => y.short - x.short || y.extra - x.extra);
  const newItems = NW.map((a) => ({ a, ev: C.filter((c) => (c.lines || []).some((l: any) => l.i === a.i)).map((c) => c.name), h: E.hfOf(a.i), act: E.actD(a) }));
  return {
    nw: E.TH().nw as number,
    events,
    affected,
    newItems,
    kpis: [
      { k: 'ev', label: 'Campaigns, seasons, new products', n: live.length, sub: 'live and upcoming' },
      { k: 'imp', label: 'Affected items', n: new Set(live.flatMap((c) => (c.lines || []).map((l: any) => l.i))).size, sub: 'ingredients or extra use' },
      { k: 'imp', label: 'Items short of stock', n: new Set(SH.map((x) => x.ln.i)).size, sub: 'for the event + normal use', warn: true },
      { k: 'new', label: 'New items under watch', n: NW.length, sub: `first ${E.TH().nw} days` },
    ],
  };
});
const nameOf = (i: string) => (engine.value ? engine.value.itemName(i) : i);
const typeName = (t: string) => (engine.value?.CPT[t] ? en(engine.value.CPT[t]) : t);

// ---------- form (campForm / bindCampForm) ----------
const form = ref<any | null>(null);
const addText = ref('');
const formError = ref<string | null>(null);
const msg = ref('');
const busy = ref(false);
const itemOptions = computed(() => {
  version.value;
  const E = engine.value;
  return E ? (E.ITEMS as any[]).slice(0, 1500).map((a) => ({ i: a.i, n: E.nmTxt(a) })) : [];
});
function newEvent() {
  formError.value = null;
  form.value = { id: 'ev:' + Date.now(), name: '', type: 'camp', start: engine.value!.SNAPD(), end: '', where: '', note: '', lines: [], isNew: 1 };
}
function editEvent(id: string) {
  formError.value = null;
  form.value = JSON.parse(JSON.stringify(engine.value!.store.camp[id]));
}
function addLine() {
  const E = engine.value!;
  const c = form.value;
  const v = addText.value.trim();
  if (!v) return;
  const a = E.IT[v] || (E.ITEMS as any[]).find((x) => E.nmTxt(x).toLowerCase().includes(v.toLowerCase())) || E.DATA?.L?.find((x: any) => x.i === v);
  const i = a ? a.i : v;
  if (c.lines.some((l: any) => l.i === i)) {
    formError.value = 'Item already added';
    return;
  }
  formError.value = null;
  c.lines.push({ i, qty: 0, note: '' });
  addText.value = '';
}
async function saveEvent() {
  const c = form.value;
  c.name = c.name.trim();
  c.where = c.where.trim();
  c.lines.forEach((l: any) => (l.qty = +l.qty || 0));
  if (!c.name) {
    formError.value = 'Write the event name';
    return;
  }
  busy.value = true;
  formError.value = null;
  try {
    const E = engine.value!;
    const r = { ...c };
    delete r.isNew;
    r.by = E.ROLE || '';
    r.at = E.nowISO();
    const m = await E.campSave(r);
    if (m === 'denied') throw new Error('You do not have edit rights');
    if (m !== 'shared') {
      await refresh();
      throw new Error(NOT_SAVED);
    }
    form.value = null;
    E.refresh();
    msg.value = 'Event saved';
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- delete ----------
const deleting = ref<any | null>(null);
async function confirmDelete() {
  busy.value = true;
  try {
    await engine.value!.campDel(deleting.value.id);
    deleting.value = null;
    engine.value!.refresh();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- template and upload (cptpl / cpup) ----------
const TEMPLATE =
  '\ufeffEvent Name,Type,Start Date,End Date,Where,Item Code,Expected Qty,Note\nحملة الشتاء,حملة تسويقية,2026-12-01,2026-12-31,كل الفروع,FG01010002,1200,\nمنتج جديد — كيك التمر,منتج جديد — مكونات من المصنع,2026-12-10,,المصنع,RM01010012,300,مكون أساسي\n';
function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'campaigns_template.csv';
  a.click();
  URL.revokeObjectURL(url);
}
async function upload(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  msg.value = '';
  formError.value = null;
  busy.value = true;
  try {
    const E = engine.value!;
    const S = E.SNAPD();
    const R = (E.rowsOf(await readWorkbook(f)) as any[]).filter((r) => 'event name' in r);
    E.need(R, ['event name', 'item code', 'expected qty']);
    const g: Record<string, any> = {};
    R.forEach((r: any) => {
      const nm = String(r['event name'] ?? '').trim();
      if (!nm) return;
      const t0 = String(r['type'] ?? '').trim();
      const t = /موسم|season/i.test(t0) ? 'season' : /مصنع|factory|ingredient|مكون/i.test(t0) ? 'newf' : /جديد|new/i.test(t0) ? 'newb' : 'camp';
      const id = 'ev:' + E.did(nm);
      const c = (g[id] = g[id] || { id, name: nm, type: t, start: E.dayOf(r['start date']) || S, end: E.dayOf(r['end date']) || '', where: String(r['where'] ?? '').trim(), note: '', lines: [] });
      const i = String(r['item code'] ?? '').trim();
      if (i) c.lines.push({ i, qty: +r['expected qty'] || 0, note: String(r['note'] ?? '').trim() });
    });
    for (const c of Object.values(g)) {
      if ((await E.campSave({ ...c, by: E.ROLE || '', at: E.nowISO() })) !== 'shared') {
        await refresh();
        throw new Error(NOT_SAVED);
      }
    }
    E.refresh();
    msg.value = `Done: ${Object.keys(g).length} events saved for the team`;
  } catch (err) {
    formError.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="view">
    <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <button
        v-for="(k, j) in view.kpis"
        :key="j"
        class="card card-pad flex min-h-[116px] flex-col text-left transition-colors hover:bg-raised"
        :class="tab === k.k && j !== 2 ? 'border-ink' : ''"
        @click="tab = k.k as any"
      >
        <span class="text-[13px] text-ink-2">{{ k.label }}</span>
        <span class="mt-2 text-[30px] leading-none font-medium tabular-nums" :class="k.warn && k.n ? 'text-bad' : ''">{{ fmt(k.n) }}</span>
        <span class="mt-auto pt-2 text-[13px] text-ink-3">{{ k.sub }}</span>
      </button>
    </div>

    <div class="mb-4 flex flex-wrap gap-2">
      <button v-for="[k, l] in [['ev', 'Events'], ['imp', 'Affected items'], ['new', 'New items']]" :key="k" class="btn btn-sm" :class="tab === k ? '' : 'btn-quiet'" @click="tab = k as any">{{ l }}</button>
    </div>

    <ErrorBox v-if="!form" :error="formError" />
    <p v-if="msg" class="notice">{{ msg }}</p>

    <!-- Events -->
    <template v-if="tab === 'ev'">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <button class="btn btn-sm gap-2" @click="newEvent"><Plus :size="14" :stroke-width="1.5" />Add campaign / season / new product</button>
        <label class="btn btn-quiet btn-sm cursor-pointer gap-2" :class="busy ? 'pointer-events-none opacity-60' : ''">
          <Upload :size="14" :stroke-width="1.5" />Upload file<input type="file" accept=".xlsx,.csv" hidden @change="upload" />
        </label>
        <button class="btn btn-quiet btn-sm gap-2" @click="downloadTemplate"><Download :size="14" :stroke-width="1.5" />Template</button>
      </div>

      <div v-if="!view.events.length" class="card card-pad text-ink-2">
        No campaigns, seasons or new products yet. Add the first event with the items it consumes and their expected quantities.
      </div>
      <div v-for="ev in view.events" :key="ev.c.id" class="card card-pad mb-4">
        <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-[17px] font-semibold">{{ ev.c.name }}</h2>
            <span class="badge" :class="TYPE_TONE[ev.c.type] ?? ''">{{ typeName(ev.c.type) }}</span>
            <span class="badge" :class="ev.st === 'live' ? 'badge-good' : ev.st === 'next' ? 'badge-tan' : ''">{{ ev.st === 'live' ? 'Live' : ev.st === 'next' ? 'Upcoming' : 'Ended' }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[13px] text-ink-2 tabular-nums">{{ ev.c.start || '—' }} → {{ ev.c.end || 'open (90 days)' }}<template v-if="ev.c.where"> · {{ ev.c.where }}</template></span>
            <button class="btn btn-quiet btn-sm gap-2" @click="editEvent(ev.c.id)"><Pencil :size="14" :stroke-width="1.5" />Edit</button>
            <button class="btn btn-quiet btn-icon btn-sm" aria-label="Delete" @click="deleting = ev.c"><Trash2 :size="14" :stroke-width="1.5" /></button>
          </div>
        </div>
        <p v-if="ev.c.note" class="mb-3 text-sm text-ink-2">{{ ev.c.note }}</p>
        <p v-if="ev.short" class="error">{{ ev.short }} items lack enough stock (with confirmed incoming) for normal use + this event's quantity.</p>
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Item</th><th class="num">Event quantity</th><th class="num">Extra per day</th><th class="num">{{ useLabel('normal use') }}</th>
                <th class="num">Stock + confirmed incoming</th><th class="num">Needed to event end</th><th class="num">Shortfall</th><th>Note</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="x in ev.L" :key="x.ln.i" :class="x.a ? 'cursor-pointer hover:bg-raised' : ''" @click="x.a && openItem(x.ln.i)">
                <td><div class="font-medium">{{ nameOf(x.ln.i) }}</div><div class="code">{{ x.ln.i }}</div></td>
                <td class="num">{{ fmt(x.ln.qty) }}</td>
                <td class="num">{{ fmt(x.daily, 1) }}</td>
                <td class="num">{{ x.a ? useNum(x.r) : '—' }}</td>
                <td class="num">{{ fmt(x.avail) }}</td>
                <td class="num">{{ fmt(x.need) }}</td>
                <td class="num"><span v-if="x.short > 0" class="font-medium text-bad">{{ fmt(x.short) }}</span><span v-else class="badge badge-good">Enough</span></td>
                <td class="text-ink-2">{{ x.ln.note || '' }}</td>
              </tr>
              <tr v-if="!ev.L.length"><td colspan="8" class="text-ink-3">No items yet. Click Edit to add them.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <!-- Affected items -->
    <div v-else-if="tab === 'imp'" class="card card-pad">
      <h2 class="mb-3 text-[17px] font-semibold">Items affected by all live and upcoming events ({{ view.affected.length }})</h2>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Item</th><th>Events</th><th class="num">Extra quantity</th><th class="num">Lasts (days) without events</th><th class="num">Largest shortfall</th></tr></thead>
          <tbody>
            <tr v-for="o in view.affected" :key="o.i" :class="o.a ? 'cursor-pointer hover:bg-raised' : ''" @click="o.a && openItem(o.i)">
              <td><div class="font-medium">{{ nameOf(o.i) }}</div><div class="code">{{ o.i }}</div></td>
              <td class="text-ink-2">{{ o.ev.join(', ') }}</td>
              <td class="num">{{ fmt(o.extra) }}</td>
              <td class="num">{{ o.a ? covNum(o.a.cov) : '—' }}</td>
              <td class="num"><span v-if="o.short > 0" class="font-medium text-bad">{{ fmt(o.short) }}</span><template v-else>—</template></td>
            </tr>
            <tr v-if="!view.affected.length"><td colspan="5" class="text-ink-3">No live or upcoming events.</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- New items -->
    <div v-else class="card card-pad">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-[17px] font-semibold">New items under watch ({{ view.newItems.length }})</h2>
        <span class="text-[13px] text-ink-3">first movement within {{ view.nw }} days</span>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Item</th><th class="num">Watch day</th><th class="num">{{ useLabel('actual use') }}</th><th class="num">Human estimate</th><th class="num">Lasts (days)</th><th>Status</th><th>In an event</th></tr></thead>
          <tbody>
            <tr v-for="r in view.newItems" :key="r.a.i" class="cursor-pointer hover:bg-raised" @click="openItem(r.a.i)">
              <td><div class="font-medium">{{ nameOf(r.a.i) }}</div><div class="code">{{ r.a.i }}</div></td>
              <td class="num">{{ r.a.dsl ?? '—' }} / {{ view.nw }}</td>
              <td class="num">{{ useNum(r.act) }}</td>
              <td class="num"><template v-if="r.h">{{ useNum(r.h) }}</template><span v-else class="badge badge-tan">needed</span></td>
              <td class="num">{{ covNum(r.a.cov) }}</td>
              <td><StatusTags :item="r.a" /></td>
              <td class="text-ink-2">{{ r.ev.length ? r.ev.join(', ') : '—' }}</td>
            </tr>
            <tr v-if="!view.newItems.length"><td colspan="7" class="text-ink-3">No new items now.</td></tr>
          </tbody>
        </table>
      </div>
      <p class="hint mt-3">A new item has no history: record a human estimate from its card, or add it to a new product event with its expected quantity.</p>
    </div>

    <!-- Event form -->
    <Modal v-if="form" :title="form.isNew ? 'New event' : 'Edit event'" wide @close="form = null">
      <ErrorBox :error="formError" />
      <div class="grid gap-x-4 sm:grid-cols-2">
        <div class="field sm:col-span-2"><label class="label" for="cfn">Name</label><input id="cfn" v-model="form.name" class="input" placeholder="Name of the campaign / season / product" /></div>
        <div class="field">
          <label class="label" for="cft">Type</label>
          <select id="cft" v-model="form.type" class="input"><option v-for="(l, k) in engine?.CPT" :key="k" :value="k">{{ en(l) }}</option></select>
        </div>
        <div class="field"><label class="label" for="cfw">Where</label><input id="cfw" v-model="form.where" class="input" placeholder="Branches / factory / region" /></div>
        <div class="field"><label class="label" for="cfs">From</label><input id="cfs" v-model="form.start" type="date" class="input" /></div>
        <div class="field"><label class="label" for="cfe">To</label><input id="cfe" v-model="form.end" type="date" class="input" /><span class="hint">No end date = 90 days</span></div>
        <div class="field sm:col-span-2"><label class="label" for="cfnote">Notes (optional)</label><textarea id="cfnote" v-model="form.note" class="input min-h-[44px] py-2" /></div>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead><tr><th>Item</th><th class="num">Expected quantity for the whole event</th><th>Note</th><th></th></tr></thead>
          <tbody>
            <tr v-for="(l, k) in form.lines" :key="l.i">
              <td><div class="font-medium">{{ nameOf(l.i) }}</div><div class="code">{{ l.i }}</div></td>
              <td class="num"><input v-model="l.qty" type="number" min="0" step="any" class="input h-8 w-28 text-right" :aria-label="'Quantity ' + l.i" /></td>
              <td><input v-model="l.note" class="input h-8 min-w-32" :aria-label="'Note ' + l.i" /></td>
              <td><button class="btn btn-quiet btn-icon btn-sm" aria-label="Remove" @click="form.lines.splice(k, 1)"><Trash2 :size="14" :stroke-width="1.5" /></button></td>
            </tr>
            <tr v-if="!form.lines.length"><td colspan="4" class="text-ink-3">No items yet</td></tr>
          </tbody>
        </table>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <input v-model="addText" list="cfitems" class="input min-w-0 flex-1" placeholder="Add an item: type code or name" @keydown.enter="addLine" />
        <datalist id="cfitems"><option v-for="o in itemOptions" :key="o.i" :value="o.i">{{ o.n }}</option></datalist>
        <button class="btn btn-quiet" @click="addLine">Add</button>
      </div>
      <p class="hint mt-3">Quantity = what the event consumes on top of normal use (campaign, season, or an ingredient of a new product in the factory or branches).</p>
      <div class="mt-5 flex justify-end gap-2">
        <button class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn" :disabled="busy" @click="saveEvent">Save for the team</button>
      </div>
    </Modal>

    <Modal v-if="deleting" title="Delete this event?" @close="deleting = null">
      <p class="text-ink-2">{{ deleting.name }} and its item quantities are removed for the whole team.</p>
      <div class="mt-5 flex justify-end gap-2">
        <button class="btn btn-quiet" @click="deleting = null">Cancel</button>
        <button class="btn btn-danger" :disabled="busy" @click="confirmDelete">Delete</button>
      </div>
    </Modal>
  </div>
</template>
