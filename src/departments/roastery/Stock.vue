<script setup lang="ts">
import { computed, ref } from 'vue';
import { Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, todayLocal } from '@/format';
import Gauge from '@/components/Gauge.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { LOW_DAYS, daysOnHand, latestLevels, shortName, type Maturing, type Stock, type StockGroup, type StockItem } from './types';
import { MATURING_DAYS, maturingLots, maturingStock, producedAfter } from '../../../worker/maturing';

const { data, error, reload } = useLoad(() => api<Stock>('/roastery/stock'));
const latest = computed(() => latestLevels(data.value?.levels ?? []));
// ---------- maturing ----------
// Roasted coffee rests 14 days before it goes to the stores; production of linked products counts as unmatured until then.
const mat = useLoad(() => api<Maturing>(`/roastery/maturing?today=${todayLocal()}`));
const roastedUnits = computed(() => {
  const units = new Map((data.value?.groups ?? []).filter((g) => g.kind === 'roasted').map((g) => [g.id, g.unit as string]));
  return new Map((data.value?.items ?? []).filter((i) => units.has(i.group_id)).map((i) => [i.id, units.get(i.group_id)!]));
});
const lots = computed(() => {
  const m = mat.data.value;
  if (!m || !data.value) return [];
  return maturingLots(m.products, m.production, roastedUnits.value, m.today);
});
const split = (itemId: number) => {
  const count = latest.value.get(itemId)?.now;
  const m = mat.data.value;
  const since = count && m ? producedAfter(m.products, m.production, roastedUnits.value, itemId, count.date) : 0;
  return maturingStock(lots.value.filter((l) => l.item_id === itemId), count, since);
};
const itemById = computed(() => new Map((data.value?.items ?? []).map((i) => [i.id, i])));
const productsFor = (itemId: number) => (mat.data.value?.products ?? []).filter((p) => p.stock_item_id === itemId).map((p) => shortName(p.name));
const daysText = (n: number) => (n === 1 ? '1 day' : `${n} days`);
const lastCount = computed(() => (data.value?.levels ?? []).reduce((m, l) => (l.date > m ? l.date : m), ''));

// Removed lots stay in the database with their history; this shows them so they can be put back.
const showRemoved = ref(false);
const removedCount = computed(() => (data.value?.items ?? []).filter((i) => !i.active).length);

const sections = computed(() =>
  (['green', 'roasted'] as const).map((kind) => ({
    kind,
    title: kind === 'green' ? 'Green beans' : 'Roasted beans',
    groups: (data.value?.groups ?? [])
      .filter((g) => g.kind === kind)
      .map((g) => {
        const items = (data.value?.items ?? [])
          .filter((i) => i.group_id === g.id && (i.active || showRemoved.value))
          .map((i) => {
            const l = latest.value.get(i.id);
            const qty = l?.now.quantity ?? 0;
            return { ...i, qty, date: l?.now.date, before: l?.before?.quantity, doh: daysOnHand(qty, g.monthly_target), mat: kind === 'roasted' ? split(i.id) : null };
          });
        const qty = items.filter((i) => i.active).reduce((s, i) => s + i.qty, 0);
        const maturing = items.filter((i) => i.active).reduce((s, i) => s + (i.mat?.unmatured ?? 0), 0);
        return { ...g, items, qty, maturing, doh: daysOnHand(qty, g.monthly_target) };
      }),
  })),
);

const busy = ref(false);
const formError = ref<string | null>(null);

// ---------- count stock ----------
const counting = ref(false);
const count = ref({ date: todayLocal(), values: {} as Record<number, string> });
function openCount() {
  formError.value = null;
  const values: Record<number, string> = {};
  for (const i of data.value?.items ?? []) if (i.active) values[i.id] = String(latest.value.get(i.id)?.now.quantity ?? '');
  count.value = { date: todayLocal(), values };
  counting.value = true;
}
async function saveCount() {
  busy.value = true;
  formError.value = null;
  try {
    const levels = Object.entries(count.value.values)
      .filter(([, v]) => v !== '' && v != null)
      .map(([id, v]) => ({ item_id: Number(id), quantity: Number(v) }));
    await api('/roastery/stock', { method: 'PUT', body: { date: count.value.date, levels } });
    counting.value = false;
    reload();
    mat.reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- group target ----------
const group = ref<StockGroup | null>(null);
const target = ref('');
function openGroup(g: StockGroup) {
  formError.value = null;
  group.value = g;
  target.value = g.monthly_target == null ? '' : String(g.monthly_target);
}
async function saveGroup() {
  busy.value = true;
  formError.value = null;
  try {
    await api(`/roastery/stock/groups/${group.value!.id}`, { method: 'PATCH', body: { monthly_target: target.value === '' ? null : Number(target.value) } });
    group.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- item ----------
const item = ref<{ id?: number; group_id: number; name: string; note: string } | null>(null);
function openItem(g: StockGroup, i?: StockItem) {
  formError.value = null;
  item.value = i ? { id: i.id, group_id: g.id, name: i.name, note: i.note } : { group_id: g.id, name: '', note: '' };
}
async function saveItem() {
  busy.value = true;
  formError.value = null;
  try {
    const it = item.value!;
    if (it.id) await api(`/roastery/stock/items/${it.id}`, { method: 'PATCH', body: { name: it.name, note: it.note } });
    else await api('/roastery/stock/items', { body: { group_id: it.group_id, name: it.name, note: it.note } });
    item.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
// ---------- remove / put back ----------
const removing = ref<{ id: number; name: string; group: string; qty: number; unit: string } | null>(null);
async function setActive(id: number, active: boolean) {
  busy.value = true;
  formError.value = null;
  try {
    await api(`/roastery/stock/items/${id}`, { method: 'PATCH', body: { active } });
    removing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const groupName = (id: number) => data.value?.groups.find((g) => g.id === id)?.name ?? '';
</script>

<template>
  <ErrorBox :error="error ?? mat.error.value" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">Last count {{ fmtDate(lastCount) }}. Days on hand = quantity ÷ monthly target × 30.</p>
    <div class="flex items-center gap-4">
      <label v-if="removedCount" class="flex items-center gap-2 text-[13px] text-ink-2">
        <input v-model="showRemoved" type="checkbox" class="h-4 w-4 accent-ink" />Show removed ({{ removedCount }})
      </label>
      <button class="btn" @click="openCount">Update stock</button>
    </div>
  </div>

  <section v-for="sec in sections" :key="sec.kind" class="mb-8">
    <h2 class="mb-3 text-[17px] font-semibold">{{ sec.title }}</h2>
    <template v-if="sec.kind === 'roasted' && mat.data.value">
      <div class="card mb-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-4">
          <h3 class="font-semibold">Unmatured roasted coffee</h3>
          <p class="text-[13px] text-ink-3">Roasted coffee rests {{ MATURING_DAYS }} days before it goes to the stores. Taken from Production.</p>
          <p class="basis-full text-[13px] text-ink-3">Matured is the last count plus roasting since, minus what is unmatured. Shipments to the stores since the count are not taken off.</p>
        </div>
        <div v-if="lots.length" class="overflow-x-auto">
          <table class="table min-w-[640px]">
            <thead><tr><th>Item</th><th>Roasted</th><th class="num">Quantity</th><th>Ready for stores</th><th class="w-48">Days left</th></tr></thead>
            <tbody>
              <tr v-for="l in lots" :key="`${l.item_id}|${l.date}`">
                <td>{{ itemById.get(l.item_id)?.name }}</td>
                <td class="whitespace-nowrap text-ink-2">{{ fmtDate(l.date) }}</td>
                <td class="num whitespace-nowrap">{{ fmt(l.quantity) }} <span class="text-[13px] text-ink-3">{{ roastedUnits.get(l.item_id) }}</span></td>
                <td class="whitespace-nowrap">{{ fmtDate(l.ready_on) }}</td>
                <td>
                  <div class="flex items-center gap-3">
                    <div class="flex h-1.5 flex-1 gap-px overflow-hidden rounded-full" :aria-label="`${daysText(l.days_left)} left`">
                      <span v-for="n in MATURING_DAYS" :key="n" class="flex-1" :class="n <= MATURING_DAYS - l.days_left ? 'bg-good' : 'bg-raised'" />
                    </div>
                    <span class="w-14 text-right text-[13px] tabular-nums" :class="l.days_left <= 2 ? 'font-medium text-good' : 'text-ink-2'">{{ daysText(l.days_left) }}</span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="px-5 py-4 text-ink-3">Nothing is maturing now. Production of linked products shows here for {{ MATURING_DAYS }} days.</p>
        <p v-if="mat.data.value.unlinked.length" class="border-t border-line px-5 py-3 text-[13px] text-ink-2">
          Not counted here, because they are not linked to a stock item: {{ mat.data.value.unlinked.join("; ") }}. Link them in Products.
        </p>
      </div>
    </template>
    <div class="grid gap-4 xl:grid-cols-2">
      <div v-for="g in sec.groups" :key="g.id" class="card min-w-0">
        <div class="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h3 class="font-semibold">{{ g.name }}</h3>
            <p class="text-[13px] text-ink-3">
              Target {{ g.monthly_target ? `${fmt(g.monthly_target)} ${g.unit} a month` : 'not set' }}
              <button class="ml-1 text-good hover:text-ink" @click="openGroup(g)">Change</button>
            </p>
          </div>
          <div class="flex items-center gap-3">
          <div class="text-right">
            <p class="whitespace-nowrap font-medium tabular-nums">{{ fmt(g.qty) }} <span class="text-[13px] text-ink-3">{{ g.unit }}</span></p>
            <p class="whitespace-nowrap text-[13px] tabular-nums" :class="g.doh != null && g.doh < LOW_DAYS ? 'font-medium text-bad' : 'text-ink-2'">
              {{ g.doh == null ? 'No target' : `${fmt(g.doh, 1)} days` }}
            </p>
            <p v-if="g.maturing" class="whitespace-nowrap text-[13px] tabular-nums text-ink-3">{{ fmt(g.maturing) }} unmatured</p>
          </div>
          <Gauge v-if="g.doh != null" :days="g.doh" :low="LOW_DAYS" size="sm" class="hidden sm:block" aria-hidden="true" />
          </div>
        </div>
        <table class="table">
          <tbody>
            <tr v-for="i in g.items" :key="i.id" :class="i.active ? '' : 'text-ink-3'">
              <td>
                <span v-if="!i.active">{{ i.name }} <span class="text-[13px]">· removed</span></span>
                <button v-else class="group flex items-center gap-1.5 text-left" @click="openItem(g, i)">
                  {{ i.name }}<Pencil :size="12" :stroke-width="1.5" class="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
                <p v-if="i.note" class="text-[13px] text-ink-3">{{ i.note }}</p>
              </td>
              <td class="num whitespace-nowrap">
                {{ fmt(i.qty) }}
                <p v-if="i.before != null && i.before !== i.qty" class="text-xs" :class="i.qty > i.before ? 'text-good' : 'text-ink-3'">
                  {{ i.qty > i.before ? '+' : '' }}{{ fmt(i.qty - i.before) }} vs last count
                </p>
                <p v-if="i.mat && i.active && (i.mat.unmatured || productsFor(i.id).length)" class="text-xs whitespace-normal text-ink-3">
                  <span :class="i.mat.matured != null && i.mat.matured < 0 ? 'text-bad' : ''" :title="i.mat.matured != null && i.mat.matured < 0 ? 'The count is lower than the coffee still maturing. Check with the roastery whether the count includes unmatured beans.' : undefined">{{ i.mat.matured == null ? 'Not counted' : `${fmt(i.mat.matured)} matured` }}</span>
                  · {{ fmt(i.mat.unmatured) }} unmatured
                  <template v-if="i.mat.next"><br />next ready in {{ daysText(i.mat.next.days_left) }}</template>
                </p>
              </td>
              <td class="num w-24 whitespace-nowrap text-ink-2" :class="i.active && i.doh != null && i.doh < LOW_DAYS && i.qty > 0 ? 'text-bad' : ''">
                {{ !i.active || i.doh == null ? '' : `${fmt(i.doh, 1)} d` }}
              </td>
              <td class="w-12 pl-0 text-right">
                <button v-if="!i.active" class="text-[13px] whitespace-nowrap text-good hover:text-ink" :disabled="busy" @click="setActive(i.id, true)">Put back</button>
                <button
                  v-else
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-bad focus-visible:outline-2 focus-visible:outline-good"
                  :aria-label="`Remove ${i.name}`"
                  :title="`Remove ${i.name}`"
                  @click="formError = null; removing = { id: i.id, name: i.name, group: g.name, qty: i.qty, unit: g.unit }"
                >
                  <Trash2 :size="14" :stroke-width="1.5" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="flex h-10 w-full items-center gap-2 border-t border-line px-5 text-[13px] text-ink-2 hover:text-ink" @click="openItem(g)">
          <Plus :size="14" :stroke-width="1.5" />Add {{ g.kind === 'green' ? 'lot' : 'item' }}
        </button>
      </div>
    </div>
  </section>

  <Modal v-if="counting" title="Update stock on hand" wide @close="counting = false">
    <form @submit.prevent="saveCount">
      <ErrorBox :error="formError" />
      <div class="field max-w-[200px]"><label class="label" for="sd">Count date</label><input id="sd" v-model="count.date" class="input" type="date" required /></div>
      <div v-for="sec in sections" :key="sec.kind" class="mb-5">
        <h3 class="mb-2 font-semibold">{{ sec.title }}</h3>
        <div class="divide-y divide-line rounded-lg border border-line">
          <template v-for="g in sec.groups" :key="g.id">
            <div v-for="i in g.items.filter((x) => x.active)" :key="i.id" class="flex items-center gap-3 px-3 py-2">
              <label :for="`s${i.id}`" class="min-w-0 flex-1 text-sm"><span class="block truncate">{{ i.name }}</span><span class="text-xs text-ink-3">{{ g.name }}</span></label>
              <input :id="`s${i.id}`" v-model="count.values[i.id]" class="input h-9 w-32 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" />
              <span class="w-8 text-[13px] text-ink-3">{{ g.unit }}</span>
            </div>
          </template>
        </div>
      </div>
      <div class="sticky bottom-0 -mx-5 -mb-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="counting = false">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save count' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="group" :title="`${group.name} target`" @close="group = null">
    <form @submit.prevent="saveGroup">
      <ErrorBox :error="formError" />
      <div class="field">
        <label class="label" for="gt">Monthly target ({{ group.unit }})</label>
        <input id="gt" v-model="target" class="input" type="number" min="0" step="any" />
        <span class="hint">Used for days on hand. Leave empty for no target.</span>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="group = null">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="item" :title="item.id ? `Edit ${item.name}` : `Add to ${groupName(item.group_id)}`" @close="item = null">
    <form @submit.prevent="saveItem">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="in">Name</label><input id="in" v-model="item.name" class="input" required maxlength="120" /></div>
      <div class="field"><label class="label" for="io">Note</label><input id="io" v-model="item.note" class="input" maxlength="500" placeholder="Optional" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="item = null">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="removing" :title="`Remove ${removing.name}`" @close="removing = null">
    <ErrorBox :error="formError" />
    <p class="mb-2 text-ink-2">
      {{ removing.name }} will no longer show in {{ removing.group }}, in stock counts or in the export.
      Its past counts stay in the history, and you can put it back with Show removed.
    </p>
    <p v-if="removing.qty > 0" class="mb-2 font-medium text-bad">
      The last count still has {{ fmt(removing.qty) }} {{ removing.unit }} of it. That will stop counting toward {{ removing.group }}.
    </p>
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="setActive(removing.id, false)">{{ busy ? 'Removing…' : 'Remove' }}</button>
    </div>
  </Modal>
</template>
