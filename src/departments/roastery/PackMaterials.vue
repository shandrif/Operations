<script setup lang="ts">
// Packaging stock: how many pouches, labels, cartons and so on are left.
// Stock = last count + deliveries since − what packing used since. Packing is taken off automatically,
// using what each product uses (set once per product). A 3-step guide shows until that setup is done.
import { computed, ref } from 'vue';
import { ArrowLeft, Check, History, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, todayLocal } from '@/format';
import { materialStock, recipeOn } from '../../../worker/packaging';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { shortName, type PackMaterial, type PackMaterialsData, type Product } from './types';

const { data, error, reload } = useLoad(() => api<PackMaterialsData>('/roastery/pack-materials'));
const products = useLoad(() => api<{ products: Product[] }>('/roastery/products'));

const showHidden = ref(false);
const rows = computed(() => {
  const d = data.value;
  if (!d) return [];
  return d.materials
    .filter((m) => m.active || showHidden.value)
    .map((m) => ({ ...m, ...materialStock(m.id, d.moves, d.lines, d.recipe) }));
});
type Row = (typeof rows.value)[number];
const status = (r: Row) =>
  !r.counted_on && !r.received ? { label: 'Not counted', cls: 'badge' }
  : r.stock <= 0 ? { label: 'Out', cls: 'badge badge-bad' }
  : r.low_level != null && r.stock <= r.low_level ? { label: 'Low', cls: 'badge badge-bad' }
  : { label: 'OK', cls: 'badge badge-good' };
// One plain line that shows how the number was reached.
const how = (r: Row) =>
  [
    r.counted_on ? `Counted ${fmt(r.counted)} on ${fmtDate(r.counted_on)}` : 'No count yet',
    r.received ? `+${fmt(r.received)} delivered` : '',
    r.used ? `−${fmt(r.used)} used in packing` : '',
  ].filter(Boolean).join(' · ');
const hiddenCount = computed(() => (data.value?.materials ?? []).filter((m) => !m.active).length);

// ---------- what each product uses ----------
const materialName = (id: number) => data.value?.materials.find((m) => m.id === id)?.name ?? '';
const usesText = (productId: number) => {
  const v = recipeOn(data.value?.recipe ?? [], productId, todayLocal());
  if (!v) return '';
  const used = v.rows.filter((r) => r.per_unit > 0);
  return used.length ? used.map((r) => `${shown(r.per_unit)} ${materialName(r.material_id)}`).join(', ') : `No packaging from ${fmtDate(v.from_date)}`;
};
const hasRecipe = (productId: number) => (data.value?.recipe ?? []).some((r) => r.product_id === productId);
const unsetPacked = computed(() => new Set(data.value?.unset_packed ?? []));
// Products that need attention first: packed but nothing set.
const productRows = computed(() =>
  (products.data.value?.products ?? [])
    .filter((p) => p.active || hasRecipe(p.id) || unsetPacked.value.has(p.id))
    .map((p, i) => ({ p, i, rank: unsetPacked.value.has(p.id) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.p),
);
const setCount = computed(() => productRows.value.filter((p) => hasRecipe(p.id)).length);

// "1/24" reads better than 0.04167 for a carton of 24. Anything else is shown exactly as stored,
// so opening and saving a product never changes an amount nobody touched.
function amountText(v: number) {
  const plain = String(v);
  if (plain.length <= 6) return plain; // 1, 2, 0.5, 0.25
  for (let d = 2; d <= 100; d++) {
    const n = v * d;
    if (Math.round(n) / d === v) return `${Math.round(n)}/${d}`; // 1/24, 2/3, 25/24 — only when exact, so saving changes nothing
  }
  return plain;
}
const shown = (v: number) => (amountText(v).includes('/') ? amountText(v) : v.toLocaleString('en-US', { maximumFractionDigits: 6 }));
function parseAmount(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const f = t.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  const v = f ? Number(f[1]) / Number(f[2]) : Number(t);
  return Number.isFinite(v) && v >= 0 ? v : NaN;
}

// ---------- setup guide ----------
const activeMaterials = computed(() => (data.value?.materials ?? []).filter((m) => m.active));
const counted = computed(() => rows.value.filter((r) => r.active && r.counted_on).length);
const steps = computed(() => [
  { done: activeMaterials.value.length > 0, text: 'Add your packaging materials', detail: activeMaterials.value.length ? `${activeMaterials.value.length} added` : 'Pouches, labels, valves, cartons' },
  { done: setCount.value > 0 && !unsetPacked.value.size, text: 'Set what each product uses', detail: activeMaterials.value.length ? `${setCount.value} of ${productRows.value.length} products set` : 'Add materials first' },
  { done: activeMaterials.value.length > 0 && counted.value === activeMaterials.value.length, text: 'Count what you have now', detail: activeMaterials.value.length ? `${counted.value} of ${activeMaterials.value.length} materials counted` : 'Add materials first' },
]);
const setupDone = computed(() => steps.value.every((s) => s.done));

const busy = ref(false);
const formError = ref<string | null>(null);
async function run(fn: () => Promise<unknown>, close: () => void) {
  busy.value = true;
  formError.value = null;
  try {
    await fn();
    close();
    await reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- material ----------
const material = ref<{ id: number; name: string; unit: string; low_level: string | number; note: string; active: boolean } | null>(null);
function openMaterial(m?: PackMaterial) {
  formError.value = null;
  material.value = m
    ? { id: m.id, name: m.name, unit: m.unit, low_level: m.low_level ?? '', note: m.note, active: !!m.active }
    : { id: 0, name: '', unit: 'pcs', low_level: '', note: '', active: true };
}
const saveMaterial = () =>
  run(async () => {
    const m = material.value!;
    const body = { name: m.name, unit: m.unit, low_level: m.low_level === '' ? null : Number(m.low_level), note: m.note, active: m.active };
    if (m.id) await api(`/roastery/pack-materials/${m.id}`, { method: 'PATCH', body });
    else await api('/roastery/pack-materials', { body });
  }, () => (material.value = null));

// ---------- delivery or count of one material ----------
const move = ref<{ material: PackMaterial; kind: 'received' | 'count'; date: string; max: string; quantity: string | number; note: string } | null>(null);
function openMove(m: PackMaterial, kind: 'received' | 'count') {
  formError.value = null;
  const today = todayLocal(); // read on each open, so a page left open overnight still gets the right day
  move.value = { material: m, kind, date: today, max: today, quantity: '', note: '' };
}
const saveMove = () =>
  run(async () => {
    const m = move.value!;
    await api(`/roastery/pack-materials/${m.material.id}/moves`, { body: { kind: m.kind, date: m.date, quantity: m.quantity === '' ? null : Number(m.quantity), note: m.note } });
  }, () => (move.value = null));

// ---------- count everything at once ----------
const countAll = ref<{ date: string; max: string; values: Record<number, string | number> } | null>(null);
function openCountAll() {
  formError.value = null;
  const today = todayLocal();
  countAll.value = { date: today, max: today, values: {} };
}
const saveCountAll = () =>
  run(async () => {
    const c = countAll.value!;
    const filled = activeMaterials.value.filter((m) => c.values[m.id] !== '' && c.values[m.id] != null);
    if (!filled.length) throw new Error('Type at least one count.');
    // One at a time; a count already saved drops out of the form, so a retry after an error does not save it twice.
    const saved: string[] = [];
    try {
      for (const m of filled) {
        await api(`/roastery/pack-materials/${m.id}/moves`, { body: { kind: 'count', date: c.date, quantity: Number(c.values[m.id]), note: '' } });
        delete c.values[m.id];
        saved.push(m.name);
      }
    } catch (e) {
      if (!saved.length) throw e;
      await reload(); // show the counts that did save
      throw new Error(`Saved ${saved.join(', ')}. The rest did not save: ${(e as Error).message} Press Save counts again for the boxes still filled in.`);
    }
  }, () => (countAll.value = null));

// ---------- history ----------
const history = ref<PackMaterial | null>(null);
const historyRows = computed(() => (data.value?.moves ?? []).filter((m) => m.material_id === history.value?.id).slice().reverse());
const removeMove = (id: number) => {
  if (!confirm('Delete this entry? The stock is worked out again without it.')) return;
  run(() => api(`/roastery/pack-moves/${id}`, { method: 'DELETE' }), () => {});
};

// ---------- products window: list, then one product's materials ----------
const productsOpen = ref(false);
function openProducts() {
  formError.value = null;
  recipe.value = null;
  productsOpen.value = true;
}
const recipe = ref<{ product: Product; isNew: boolean; from: string; values: Record<number, string>; loaded: string } | null>(null);
const normValues = (v: Record<number, string>) => JSON.stringify(Object.entries(v).filter(([, x]) => String(x ?? '').trim() !== '').map(([k, x]) => [k, String(x).trim()]));
// The amounts shown are what the product used on the chosen date; saving makes them what it uses from that date on.
function valuesOn(productId: number, on: string) {
  const values: Record<number, string> = {};
  for (const r of recipeOn(data.value?.recipe ?? [], productId, on)?.rows ?? []) if (r.per_unit > 0) values[r.material_id] = amountText(r.per_unit);
  return values;
}
function openRecipe(p: Product) {
  formError.value = null;
  const from = todayLocal();
  const values = valuesOn(p.id, from);
  recipe.value = { product: p, isNew: !hasRecipe(p.id), from, values, loaded: normValues(values) };
}
// A new date shows that date's amounts, unless amounts were already typed: those are kept for the new date.
function changeFrom(v: string) {
  const r = recipe.value;
  if (!r || !v) return;
  r.from = v;
  if (normValues(r.values) !== r.loaded) return;
  r.values = valuesOn(r.product.id, v);
  r.loaded = normValues(r.values);
}
const laterVersion = computed(() => {
  const r = recipe.value;
  if (!r) return null;
  return [...new Set((data.value?.recipe ?? []).filter((x) => x.product_id === r.product.id && x.from_date > r.from).map((x) => x.from_date))].sort()[0] ?? null;
});
const recipeMaterials = computed(() => (data.value?.materials ?? []).filter((m) => m.active || recipe.value?.values[m.id]));
const saveRecipe = () =>
  run(async () => {
    const r = recipe.value!;
    const items: { material_id: number; per_unit: number }[] = [];
    for (const [id, text] of Object.entries(r.values)) {
      const v = parseAmount(String(text ?? ''));
      if (v == null || v === 0) continue;
      if (Number.isNaN(v)) throw new Error(`"${text}" for ${materialName(Number(id))} is not a number. Type a number like 1, 2 or 1/24.`);
      items.push({ material_id: Number(id), per_unit: v });
    }
    await api(`/roastery/pack-recipe/${r.product.id}`, { method: 'PUT', body: { from: r.from, items } });
  }, () => (recipe.value = null));
const unitWord = (p: Product) => (p.unit === 'pcs' ? 'piece' : p.unit === 'L' ? 'litre' : 'kg');
</script>

<template>
  <ErrorBox :error="error ?? products.error.value" />

  <template v-if="data && products.data.value">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="text-ink-2">How much packaging is left. Packing entered on the Packaging tab is taken off by itself.</p>
      <div class="flex flex-wrap items-center gap-2">
        <button v-if="setupDone" class="btn btn-quiet" @click="openProducts">What products use</button>
        <button v-if="activeMaterials.length" class="btn btn-quiet" @click="openCountAll">Count stock</button>
        <button class="btn" @click="openMaterial()"><Plus :size="16" :stroke-width="1.5" />Add material</button>
      </div>
    </div>

    <!-- Setup guide: stays until the three steps are done -->
    <section v-if="!setupDone" class="card card-pad mb-6">
      <h3 class="font-semibold">Set up in 3 steps</h3>
      <p class="mb-4 text-[13px] text-ink-3">Once these are done, stock goes down by itself as packing is entered</p>
      <ol class="divide-y divide-line">
        <li v-for="(s, i) in steps" :key="i" class="flex flex-wrap items-center gap-3 py-3">
          <span class="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-medium" :class="s.done ? 'bg-good-soft text-good' : 'bg-raised text-ink-2'">
            <Check v-if="s.done" :size="16" :stroke-width="1.5" /><template v-else>{{ i + 1 }}</template>
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm" :class="s.done ? 'text-ink-2' : ''">{{ s.text }}</p>
            <p class="text-[13px] text-ink-3">{{ s.detail }}</p>
          </div>
          <button v-if="i === 0" class="btn btn-quiet btn-sm" @click="openMaterial()">Add material</button>
          <button v-if="i === 1" class="btn btn-quiet btn-sm" :disabled="!activeMaterials.length" @click="openProducts">Set up products</button>
          <button v-if="i === 2" class="btn btn-quiet btn-sm" :disabled="!activeMaterials.length" @click="openCountAll">Count stock</button>
        </li>
      </ol>
    </section>

    <p v-if="unsetPacked.size" class="error">
      {{ unsetPacked.size }} packed {{ unsetPacked.size === 1 ? 'product has' : 'products have' }} no materials set, so {{ unsetPacked.size === 1 ? 'its' : 'their' }} packing is not taken off stock.
      <button class="font-medium underline underline-offset-2" @click="openProducts">Set them up</button>
    </p>

    <section v-if="rows.length" class="card mb-4 divide-y divide-line">
      <div v-for="r in rows" :key="r.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4" :class="r.active ? '' : 'opacity-60'">
        <div class="min-w-0 flex-1 basis-56">
          <button class="text-left font-medium hover:text-good" :title="`Edit ${r.name}`" @click="openMaterial(r)">{{ r.name }}</button>
          <p class="text-[13px] text-ink-3">{{ how(r) }}</p>
        </div>
        <div class="flex items-center gap-3">
          <p class="num w-28 text-right text-lg tabular-nums" :class="status(r).label === 'Out' ? 'text-bad' : ''">{{ fmt(r.stock) }} <span class="text-[13px] text-ink-3">{{ r.unit }}</span></p>
          <span class="w-24"><span :class="status(r).cls">{{ status(r).label }}</span></span>
        </div>
        <div class="flex items-center gap-1">
          <button class="btn btn-quiet btn-sm" @click="openMove(r, 'received')">Add delivery</button>
          <button class="btn btn-quiet btn-sm" @click="openMove(r, 'count')">Count</button>
          <button class="btn btn-quiet btn-icon btn-sm" :aria-label="`History of ${r.name}`" :title="'History'" @click="history = r"><History :size="16" :stroke-width="1.5" /></button>
        </div>
      </div>
    </section>
    <label v-if="hiddenCount" class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="showHidden" type="checkbox" class="h-4 w-4 accent-ink" />Show materials not in use ({{ hiddenCount }})</label>
  </template>

  <Modal v-if="material" :title="material.id ? `Edit ${material.name}` : 'Add material'" @close="material = null">
    <form @submit.prevent="saveMaterial">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="mn">Name</label><input id="mn" v-model="material.name" class="input" required maxlength="80" placeholder="For example 250 g pouch" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="mu">Unit</label><input id="mu" v-model="material.unit" class="input" maxlength="20" placeholder="pcs" /></div>
        <div class="field"><label class="label" for="ml">Warn me below</label><input id="ml" v-model="material.low_level" class="input" type="number" min="0" step="any" placeholder="Optional" /></div>
      </div>
      <div class="field"><label class="label" for="mo">Note</label><input id="mo" v-model="material.note" class="input" maxlength="300" placeholder="Optional, for example supplier" /></div>
      <label v-if="material.id" class="mb-4 flex items-center gap-2 text-sm"><input v-model="material.active" type="checkbox" class="h-4 w-4 accent-ink" />In use</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="material = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="move" :title="move.kind === 'received' ? `Add delivery: ${move.material.name}` : `Count: ${move.material.name}`" @close="move = null">
    <form @submit.prevent="saveMove">
      <ErrorBox :error="formError" />
      <p class="mb-4 text-[13px] text-ink-2">{{ move.kind === 'received' ? 'How many arrived. This is added to the stock.' : 'How many you have. This replaces the stock. Count at the start of the day, before packing.' }}</p>
      <div class="grid grid-cols-2 gap-3">
        <div class="field">
          <label class="label" for="vq">{{ move.kind === 'received' ? 'Quantity' : 'Counted' }} ({{ move.material.unit }})</label>
          <input id="vq" v-model="move.quantity" class="input text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" required />
        </div>
        <div class="field"><label class="label" for="vd">Date</label><input id="vd" v-model="move.date" class="input" type="date" :max="move.max" required /></div>
      </div>
      <div class="field"><label class="label" for="vn">Note</label><input id="vn" v-model="move.note" class="input" maxlength="300" placeholder="Optional" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="move = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="countAll" title="Count stock" @close="countAll = null">
    <form @submit.prevent="saveCountAll">
      <ErrorBox :error="formError" />
      <p class="mb-4 text-[13px] text-ink-2">Type how many you have of each. Leave a box empty to skip it. Count at the start of the day, before packing.</p>
      <div class="field"><label class="label" for="cd">Date</label><input id="cd" v-model="countAll.date" class="input w-44" type="date" :max="countAll.max" required /></div>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="m in activeMaterials" :key="m.id" class="flex items-center gap-3 px-3 py-2">
          <label :for="`c${m.id}`" class="min-w-0 flex-1 truncate text-sm">{{ m.name }}</label>
          <input :id="`c${m.id}`" v-model="countAll.values[m.id]" class="input h-9 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" />
          <span class="w-10 text-[13px] text-ink-3">{{ m.unit }}</span>
        </div>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="countAll = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save counts' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="history" :title="`${history.name}: deliveries and counts`" wide @close="history = null">
    <ErrorBox :error="formError" />
    <div class="overflow-x-auto">
      <table class="table min-w-[520px] text-[13px]">
        <thead><tr><th>Date</th><th>Entry</th><th class="num">Quantity</th><th>Note</th><th>By</th><th /></tr></thead>
        <tbody>
          <tr v-for="m in historyRows" :key="m.id">
            <td class="whitespace-nowrap">{{ fmtDate(m.date) }}</td>
            <td>{{ m.kind === 'count' ? 'Count' : 'Delivery' }}</td>
            <td class="num">{{ fmt(m.quantity) }}</td>
            <td class="text-ink-2">{{ m.note }}</td>
            <td class="text-ink-3">{{ m.created_by_name }}</td>
            <td class="w-10"><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Delete ${m.kind === 'count' ? 'count' : 'delivery'} on ${fmtDate(m.date)}`" :disabled="busy" @click="removeMove(m.id)"><Trash2 :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!historyRows.length"><td colspan="6" class="text-ink-3">No deliveries or counts yet</td></tr>
        </tbody>
      </table>
    </div>
    <p class="mt-3 text-[13px] text-ink-3">Delete an entry made by mistake. Packing is not listed here; it is taken off automatically.</p>
  </Modal>

  <Modal v-if="productsOpen && data" :title="recipe ? shortName(recipe.product.name) : 'What each product uses'" wide @close="productsOpen = false">
    <!-- List of products -->
    <template v-if="!recipe">
      <p class="mb-4 text-[13px] text-ink-2">For each product you pack, say what one bag or pack uses. Products you do not pack can stay empty.</p>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="p in productRows" :key="p.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <div class="min-w-0 flex-1 basis-48">
            <p class="text-sm">{{ shortName(p.name) }}</p>
            <p class="text-[13px]" :class="usesText(p.id) ? 'text-ink-2' : unsetPacked.has(p.id) ? 'text-bad' : 'text-ink-3'">
              {{ usesText(p.id) || (unsetPacked.has(p.id) ? 'Not set, and already packed' : 'Not set') }}
            </p>
          </div>
          <button class="btn btn-quiet btn-sm" @click="openRecipe(p)">{{ hasRecipe(p.id) ? 'Change' : 'Set' }}</button>
        </div>
      </div>
      <div class="mt-5 flex justify-end"><button class="btn" @click="productsOpen = false">Done</button></div>
    </template>

    <!-- One product -->
    <form v-else @submit.prevent="saveRecipe">
      <ErrorBox :error="formError" />
      <p class="mb-4 text-[13px] text-ink-2">What one {{ unitWord(recipe.product) }} uses. Leave empty what it does not use. For a carton that holds 24, type 1/24.<template v-if="!recipe.isNew"> Leave every box empty if it no longer uses any packaging.</template></p>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="m in recipeMaterials" :key="m.id" class="flex items-center gap-3 px-3 py-2">
          <label :for="`r${m.id}`" class="min-w-0 flex-1 truncate text-sm">{{ m.name }}</label>
          <input :id="`r${m.id}`" v-model="recipe.values[m.id]" class="input h-9 w-28 text-right tabular-nums" type="text" autocomplete="off" placeholder="0" />
          <span class="w-10 text-[13px] text-ink-3">{{ m.unit }}</span>
        </div>
      </div>
      <!-- Only when changing: packing before the date keeps what it used -->
      <div v-if="!recipe.isNew" class="field mt-4">
        <label class="label" for="rf">Use from</label>
        <input id="rf" :value="recipe.from" class="input w-44" type="date" required @change="changeFrom(($event.target as HTMLInputElement).value)" />
        <span class="hint">Packing before this date keeps the old amounts.<template v-if="laterVersion"> From {{ fmtDate(laterVersion) }} the change made then still applies.</template></span>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="recipe = null"><ArrowLeft :size="16" :stroke-width="1.5" />All products</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
