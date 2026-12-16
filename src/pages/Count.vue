<script setup lang="ts">
// The warehouse count link: no sign-in. Pick your warehouse, then enter today's mug count and shipments.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CheckCircle2 } from 'lucide-vue-next';
import { api } from '@/api';
import { addDays, fmt, fmtDay } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { CATEGORIES, type Category } from '@/departments/warehouse/types';

interface Wh { id: number; name: string; region: string; counts_mugs: number; ships: number }
interface Data {
  department: string;
  today: string;
  warehouses: Wh[];
  mugs: { id: number; category: Category; name: string }[];
  counts: { mug_id: number; warehouse_id: number; date: string; quantity: number }[];
  shipments: { warehouse_id: number; date: string; orders: number; on_time: number; emergency: number; reason: string }[];
}

const token = location.pathname.split('/')[2] ?? '';
const data = ref<Data | null>(null);
const loadError = ref<string | null>(null);
// Only the newest request counts, so a slow older reply never replaces fresher numbers.
let run = 0;
async function load() {
  const mine = ++run;
  try {
    const d = await api<Data>(`/count/${token}`);
    if (mine !== run) return;
    data.value = d;
    loadError.value = null;
  } catch (e) {
    if (mine === run) loadError.value = (e as Error).message;
  }
}

// The name and warehouse are remembered on this phone, so tomorrow it opens ready to count.
const name = ref(localStorage.getItem('count:name') ?? '');
const whId = ref(Number(localStorage.getItem('count:warehouse')) || 0);
watch(name, (v) => localStorage.setItem('count:name', v));
watch(whId, (v) => localStorage.setItem('count:warehouse', String(v)));
// A warehouse remembered on this phone that is no longer in the list starts again from the placeholder.
watch(data, (d) => {
  if (d && whId.value && !d.warehouses.some((w) => w.id === whId.value)) whId.value = 0;
});
const wh = computed(() => data.value?.warehouses.find((w) => w.id === whId.value) ?? null);
const day = ref<'today' | 'yesterday'>('today');
const date = computed(() => (data.value ? (day.value === 'today' ? data.value.today : addDays(data.value.today, -1)) : ''));
const tab = ref<'mugs' | 'shipments'>('mugs');
// Riyadh and Jeddah count mugs under one name and enter shipments under their shipping warehouses.
const shipsUnder = computed(() =>
  wh.value && !wh.value.ships ? (data.value?.warehouses ?? []).filter((w) => w.ships && !w.counts_mugs && w.region === wh.value!.region) : [],
);
watch(wh, (w) => {
  if (w && !w.counts_mugs) tab.value = 'shipments';
  if (w && !w.ships) tab.value = 'mugs';
});

// ---------- mug count, filled in with this warehouse's count for the chosen day, or the one before it ----------
const qty = ref<Record<number, string>>({});
const lastCount = ref<string | null>(null);
function fillMugs() {
  const d = data.value;
  if (!d || !wh.value) return;
  // Newest first per mug, so the first count on or before the chosen day is the one to start from.
  const mine = d.counts.filter((c) => c.warehouse_id === wh.value!.id && c.date <= date.value).sort((a, b) => b.date.localeCompare(a.date));
  qty.value = Object.fromEntries(d.mugs.map((m) => [m.id, String(mine.find((c) => c.mug_id === m.id)?.quantity ?? '')]));
  lastCount.value = mine[0]?.date ?? null;
}
const groups = computed(() =>
  CATEGORIES.map((c) => ({ ...c, mugs: (data.value?.mugs ?? []).filter((m) => m.category === c.key) })).filter((g) => g.mugs.length),
);
const filled = computed(() => Object.values(qty.value).filter((v) => v !== '').length);

// ---------- shipments, filled in with what was already entered for that day ----------
const ship = ref({ orders: '', on_time: '', emergency: '', reason: '' });
function fillShip() {
  const s = data.value?.shipments.find((x) => x.warehouse_id === whId.value && x.date === date.value);
  ship.value = s ? { orders: String(s.orders), on_time: String(s.on_time), emergency: String(s.emergency), reason: s.reason } : { orders: '', on_time: '', emergency: '0', reason: '' };
}
// Forms refill when the warehouse or day changes, never on a reload, so typing in one tab survives saving the other.
function fillBoth() {
  fillMugs();
  fillShip();
}
watch([whId, date], fillBoth);
load().then(fillBoth);

// A page left open overnight: on coming back, fetch again and move to the new day.
async function onVisible() {
  if (document.visibilityState !== 'visible' || !data.value) return;
  const before = data.value.today;
  await load();
  if (data.value.today !== before) {
    day.value = 'today';
    fillBoth();
  }
}
document.addEventListener('visibilitychange', onVisible);
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible));

const busy = ref(false);
const error = ref<string | null>(null);
const done = ref<string | null>(null);
async function saveMugs() {
  error.value = null;
  done.value = null;
  const counts = Object.entries(qty.value)
    .filter(([, v]) => v !== '')
    .map(([id, v]) => ({ mug_id: Number(id), quantity: Number(v) }));
  busy.value = true;
  try {
    await api(`/count/${token}/mugs`, { method: 'PUT', body: { warehouse_id: whId.value, date: date.value, name: name.value, counts } });
    done.value = `Mug count saved for ${wh.value!.name}, ${fmtDay(date.value)}. ${counts.length} mugs. Thank you.`;
    lastCount.value = date.value;
    await load();
    scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function saveShip() {
  error.value = null;
  done.value = null;
  busy.value = true;
  try {
    await api(`/count/${token}/shipments`, { method: 'PUT', body: { warehouse_id: whId.value, date: date.value, name: name.value, ...ship.value } });
    done.value = `Shipments saved for ${wh.value!.name}, ${fmtDay(date.value)}. Thank you.`;
    await load();
    scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const delayed = computed(() => {
  const o = Number(ship.value.orders);
  const t = Number(ship.value.on_time);
  return ship.value.orders !== '' && ship.value.on_time !== '' && o >= t ? o - t : null;
});
</script>

<template>
  <div class="min-h-full bg-page">
    <header class="flex h-14 items-center gap-2 bg-side px-4 text-card">
      <span class="font-semibold"><span class="text-page/80">½</span>M</span>
      <span class="text-side-muted">Warehouse count</span>
    </header>

    <main class="mx-auto max-w-xl px-4 pt-5 pb-28">
      <ErrorBox :error="loadError" />
      <template v-if="data">
        <div v-if="done" class="notice flex items-start gap-2" role="status"><CheckCircle2 :size="18" :stroke-width="1.5" class="mt-0.5 shrink-0" />{{ done }}</div>

        <div class="card card-pad mb-4">
          <div class="field">
            <label class="label" for="cn">Your name</label>
            <input id="cn" v-model="name" class="input h-11" maxlength="60" autocomplete="name" placeholder="So your manager knows who counted" />
          </div>
          <div class="field">
            <label class="label" for="cw">Warehouse</label>
            <select id="cw" v-model="whId" class="input h-11">
              <option :value="0" disabled>Choose your warehouse</option>
              <option v-for="w in data.warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
            </select>
          </div>
          <div class="mb-0 flex gap-2" role="radiogroup" aria-label="Day">
            <button
              v-for="d in (['today', 'yesterday'] as const)"
              :key="d"
              type="button"
              role="radio"
              :aria-checked="day === d"
              class="h-10 flex-1 rounded-lg border text-sm transition-colors"
              :class="day === d ? 'border-ink bg-ink font-medium text-card' : 'border-line-strong bg-card text-ink-2'"
              @click="day = d"
            >
              {{ d === 'today' ? 'Today' : 'Yesterday' }}, {{ fmtDay(d === 'today' ? data.today : addDays(data.today, -1)) }}
            </button>
          </div>
        </div>

        <template v-if="wh">
          <div v-if="wh.counts_mugs && wh.ships" class="mb-4 flex gap-1 rounded-full border border-line bg-card p-1">
            <button v-for="t in (['mugs', 'shipments'] as const)" :key="t" type="button" class="h-9 flex-1 rounded-full text-sm transition-colors" :class="tab === t ? 'bg-ink font-medium text-card' : 'text-ink-2'" @click="tab = t">
              {{ t === 'mugs' ? 'Mug count' : 'Shipments' }}
            </button>
          </div>

          <ErrorBox :error="error" />

          <p v-if="shipsUnder.length" class="mb-4 rounded-lg border border-line bg-card px-4 py-3 text-[13px] text-ink-2">
            Shipments for {{ wh.name }} are entered under
            <template v-for="(w, i) in shipsUnder" :key="w.id">
              <span v-if="i">{{ i === shipsUnder.length - 1 ? ' or ' : ', ' }}</span>
              <button type="button" class="font-medium text-ink underline underline-offset-2" @click="whId = w.id">{{ w.name }}</button>
            </template>
          </p>

          <!-- Mug count -->
          <form v-if="tab === 'mugs' && wh.counts_mugs" @submit.prevent="saveMugs">
            <p class="mb-3 text-[13px] text-ink-2">
              Filled in with {{ lastCount ? `the last count from ${fmtDay(lastCount)}` : 'nothing yet' }}. Change what is different and save. Leave a box empty to skip a mug.
            </p>
            <section v-for="g in groups" :key="g.key" class="card mb-4">
              <h2 class="border-b border-line px-4 py-3 font-semibold">{{ g.label }}</h2>
              <div class="divide-y divide-line">
                <label v-for="m in g.mugs" :key="m.id" class="flex items-center gap-3 px-4 py-2">
                  <span class="min-w-0 flex-1 text-[15px]">{{ m.name }}</span>
                  <input v-model="qty[m.id]" class="input h-10 w-28 text-right tabular-nums" type="number" min="0" step="1" inputmode="numeric" :aria-label="m.name" />
                </label>
              </div>
            </section>
            <div class="fixed inset-x-0 bottom-0 border-t border-line bg-card/95 px-4 py-3 backdrop-blur">
              <div class="mx-auto flex max-w-xl items-center gap-3">
                <p class="flex-1 text-[13px] text-ink-2">{{ filled }} of {{ data.mugs.length }} mugs</p>
                <button class="btn h-11 px-6" :disabled="busy || !name.trim() || !filled">{{ busy ? 'Saving…' : 'Save count' }}</button>
              </div>
            </div>
          </form>

          <!-- Shipments -->
          <form v-if="tab === 'shipments' && wh.ships" class="card card-pad" @submit.prevent="saveShip">
            <div class="grid grid-cols-2 gap-3">
              <div class="field"><label class="label" for="so">Total orders</label><input id="so" v-model="ship.orders" class="input h-11 tabular-nums" type="number" min="0" step="1" inputmode="numeric" required /></div>
              <div class="field"><label class="label" for="st">Shipped on time</label><input id="st" v-model="ship.on_time" class="input h-11 tabular-nums" type="number" min="0" step="1" inputmode="numeric" required /></div>
            </div>
            <p v-if="delayed != null" class="-mt-2 mb-4 text-[13px]" :class="delayed ? 'text-bad' : 'text-ink-3'">{{ delayed ? `${fmt(delayed)} not on time` : 'All on time' }}</p>
            <div class="field">
              <label class="label" for="se">Emergency shipments</label>
              <input id="se" v-model="ship.emergency" class="input h-11 tabular-nums" type="number" min="0" step="1" inputmode="numeric" required />
              <span class="hint">A branch ran out or nearly ran out, so items were sent urgently</span>
            </div>
            <div class="field"><label class="label" for="sr">Reason or notes</label><textarea id="sr" v-model="ship.reason" class="input min-h-20 py-2" maxlength="500" placeholder="Optional" /></div>
            <button class="btn h-11 w-full" :disabled="busy || !name.trim()">{{ busy ? 'Saving…' : 'Save shipments' }}</button>
          </form>
        </template>
        <p v-else class="text-center text-ink-2">Choose your warehouse to start</p>
      </template>
    </main>
  </div>
</template>
