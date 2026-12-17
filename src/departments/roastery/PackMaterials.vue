<script setup lang="ts">
// Packaging material: stock (last count + received - used by packing), what each product uses, receipts and counts.
import { computed, ref } from 'vue';
import { Plus, Trash2 } from 'lucide-vue-next';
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
const low = (r: (typeof rows.value)[number]) => r.stock < 0 || (r.low_level != null && r.stock <= r.low_level);
const materialName = (id: number) => data.value?.materials.find((m) => m.id === id)?.name ?? '';
const versionsOf = (productId: number) => [...new Set((data.value?.recipe ?? []).filter((r) => r.product_id === productId).map((r) => r.from_date))].sort();
const recipeText = (productId: number, on = todayLocal()) =>
  (recipeOn(data.value?.recipe ?? [], productId, on)?.rows ?? [])
    .map((r) => `${fmt(r.per_unit, r.per_unit % 1 ? 3 : 0)} × ${materialName(r.material_id)}`)
    .join(', ');
const productRows = computed(() => (products.data.value?.products ?? []).filter((p) => p.active || recipeText(p.id)));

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

// ---------- received / count ----------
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

// ---------- history ----------
const history = ref<PackMaterial | null>(null);
const historyRows = computed(() => (data.value?.moves ?? []).filter((m) => m.material_id === history.value?.id).slice().reverse());
const removeMove = (id: number) => {
  if (!confirm('Delete this entry? The stock is worked out again without it.')) return;
  run(() => api(`/roastery/pack-moves/${id}`, { method: 'DELETE' }), () => {});
};

// ---------- recipe ----------
const recipe = ref<{ product: Product; from: string; values: Record<number, string | number>; loaded: string } | null>(null);
const normValues = (v: Record<number, string | number>) => JSON.stringify(Object.entries(v).filter(([, x]) => x !== '' && x != null).map(([k, x]) => [k, String(x)]));
// The amounts shown are the version in force on the chosen date; saving makes them the version from that date on.
function valuesOn(productId: number, on: string) {
  const values: Record<number, string | number> = {};
  for (const r of recipeOn(data.value?.recipe ?? [], productId, on)?.rows ?? []) values[r.material_id] = r.per_unit;
  return values;
}
function openRecipe(p: Product) {
  formError.value = null;
  const from = todayLocal();
  const values = valuesOn(p.id, from);
  recipe.value = { product: p, from, values, loaded: normValues(values) };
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
const recipeMaterials = computed(() => (data.value?.materials ?? []).filter((m) => m.active || recipe.value?.values[m.id]));
const recipeVersions = computed(() => (recipe.value ? versionsOf(recipe.value.product.id) : []));
const saveRecipe = () =>
  run(async () => {
    const r = recipe.value!;
    const items = Object.entries(r.values).filter(([, v]) => v !== '' && v != null && Number(v) > 0).map(([id, v]) => ({ material_id: Number(id), per_unit: Number(v) }));
    await api(`/roastery/pack-recipe/${r.product.id}`, { method: 'PUT', body: { from: r.from, items } });
  }, () => (recipe.value = null));
const hiddenCount = computed(() => (data.value?.materials ?? []).filter((m) => !m.active).length);
</script>

<template>
  <ErrorBox :error="error ?? products.error.value" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">Stock is the last count, plus what came in, minus what packing used</p>
    <div class="flex items-center gap-4">
      <label v-if="hiddenCount" class="flex items-center gap-2 text-[13px] text-ink-2"><input v-model="showHidden" type="checkbox" class="h-4 w-4 accent-ink" />Show not in use ({{ hiddenCount }})</label>
      <button class="btn" @click="openMaterial()"><Plus :size="16" :stroke-width="1.5" />Add material</button>
    </div>
  </div>

  <template v-if="data && products.data.value">
    <section class="card mb-6 overflow-x-auto">
      <table class="table min-w-[860px] text-[13px]">
        <thead>
          <tr><th>Material</th><th class="num">Stock now</th><th class="num">Low at</th><th>Last count</th><th class="num">In since</th><th class="num">Used since</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id" :class="r.active ? '' : 'text-ink-3'">
            <td>
              <button class="text-left hover:text-good" @click="openMaterial(r)">{{ r.name }}</button>
              <p v-if="r.note" class="text-ink-3">{{ r.note }}</p>
            </td>
            <td class="num whitespace-nowrap font-medium" :class="low(r) ? 'text-bad' : ''">{{ fmt(r.stock) }} <span class="font-normal text-ink-3">{{ r.unit }}</span></td>
            <td class="num text-ink-2">{{ r.low_level == null ? '' : fmt(r.low_level) }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ r.counted_on ? `${fmt(r.counted)} on ${fmtDate(r.counted_on)}` : 'Not counted' }}</td>
            <td class="num">{{ r.received ? fmt(r.received) : '' }}</td>
            <td class="num">{{ r.used ? fmt(r.used) : '' }}</td>
            <td class="whitespace-nowrap text-right">
              <button class="btn btn-quiet btn-sm" @click="openMove(r, 'received')">Received</button>
              <button class="btn btn-quiet btn-sm ml-1" @click="openMove(r, 'count')">Count</button>
              <button class="btn btn-quiet btn-sm ml-1" @click="history = r">History</button>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="7" class="text-ink-3">No packaging material yet. Add pouches, labels, valves and cartons.</td></tr>
        </tbody>
      </table>
    </section>

    <section class="card overflow-x-auto">
      <div class="border-b border-line px-5 py-4">
        <h3 class="font-semibold">What each product uses</h3>
        <p class="text-[13px] text-ink-3">Packaging for one unit of the product, for example 1 pouch, 1 label and 1/24 of a carton for a 250 g bag</p>
      </div>
      <table class="table min-w-[640px] text-[13px]">
        <tbody>
          <tr v-for="p in productRows" :key="p.id">
            <td>{{ shortName(p.name) }}<p class="code">{{ p.code }}</p></td>
            <td :class="recipeText(p.id) ? '' : 'text-ink-3'">
              {{ recipeText(p.id) || 'Not set' }}
              <p v-if="versionsOf(p.id).length > 1" class="text-ink-3">Since {{ fmtDate(recipeOn(data.recipe, p.id, todayLocal())!.from_date) }} · {{ versionsOf(p.id).length }} versions</p>
            </td>
            <td class="w-20 text-right"><button class="btn btn-quiet btn-sm" :disabled="!data.materials.length" @click="openRecipe(p)">Edit</button></td>
          </tr>
        </tbody>
      </table>
    </section>
  </template>

  <Modal v-if="material" :title="material.id ? `Edit ${material.name}` : 'Add material'" @close="material = null">
    <form @submit.prevent="saveMaterial">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="mn">Name</label><input id="mn" v-model="material.name" class="input" required maxlength="80" placeholder="250 g pouch" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="mu">Counted in</label><input id="mu" v-model="material.unit" class="input" maxlength="20" placeholder="pcs" /></div>
        <div class="field"><label class="label" for="ml">Low at</label><input id="ml" v-model="material.low_level" class="input" type="number" min="0" step="any" /><span class="hint">Stock at or below this shows in red</span></div>
      </div>
      <div class="field"><label class="label" for="mo">Note</label><input id="mo" v-model="material.note" class="input" maxlength="300" placeholder="Optional" /></div>
      <label v-if="material.id" class="mb-4 flex items-center gap-2 text-sm"><input v-model="material.active" type="checkbox" class="h-4 w-4 accent-ink" />In use</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="material = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="move" :title="move.kind === 'received' ? `${move.material.name} received` : `Count ${move.material.name}`" @close="move = null">
    <form @submit.prevent="saveMove">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="vd">Date</label><input id="vd" v-model="move.date" class="input" type="date" :max="move.max" required /></div>
        <div class="field">
          <label class="label" for="vq">{{ move.kind === 'received' ? 'Quantity received' : 'Quantity counted' }} ({{ move.material.unit }})</label>
          <input id="vq" v-model="move.quantity" class="input text-right tabular-nums" type="number" min="0" step="any" required />
        </div>
      </div>
      <p v-if="move.kind === 'count'" class="hint -mt-2 mb-4">Count before the day's packing and deliveries. Anything packed or received on this date is taken off or added after the count</p>
      <div class="field"><label class="label" for="vn">Note</label><input id="vn" v-model="move.note" class="input" maxlength="300" placeholder="Optional, for example supplier or delivery note" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="move = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="history" :title="`${history.name} history`" wide @close="history = null">
    <ErrorBox :error="formError" />
    <table class="table text-[13px]">
      <thead><tr><th>Date</th><th>Entry</th><th class="num">Quantity</th><th>Note</th><th>By</th><th /></tr></thead>
      <tbody>
        <tr v-for="m in historyRows" :key="m.id">
          <td class="whitespace-nowrap">{{ fmtDate(m.date) }}</td>
          <td>{{ m.kind === 'count' ? 'Count' : 'Received' }}</td>
          <td class="num">{{ fmt(m.quantity) }}</td>
          <td class="text-ink-2">{{ m.note }}</td>
          <td class="text-ink-3">{{ m.created_by_name }}</td>
          <td class="w-10"><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Delete ${m.kind} on ${fmtDate(m.date)}`" :disabled="busy" @click="removeMove(m.id)"><Trash2 :size="16" :stroke-width="1.5" /></button></td>
        </tr>
        <tr v-if="!historyRows.length"><td colspan="6" class="text-ink-3">No receipts or counts yet</td></tr>
      </tbody>
    </table>
  </Modal>

  <Modal v-if="recipe" :title="`What ${shortName(recipe.product.name)} uses`" @close="recipe = null">
    <form @submit.prevent="saveRecipe">
      <ErrorBox :error="formError" />
      <div class="field">
        <label class="label" for="rf">Applies from</label>
        <input id="rf" :value="recipe.from" class="input w-44" type="date" required @change="changeFrom(($event.target as HTMLInputElement).value)" />
        <span class="hint">Packing from this date on uses these amounts. Earlier packing keeps the amounts it was packed with. Clear every amount to remove the version for this date.</span>
      </div>
      <p v-if="recipeVersions.length" class="-mt-2 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-3">
        Versions:
        <button v-for="v in recipeVersions" :key="v" type="button" class="underline-offset-2 hover:text-ink hover:underline" :class="v === recipe.from ? 'text-ink' : ''" @click="changeFrom(v)">{{ fmtDate(v) }}</button>
      </p>
      <p class="mb-4 text-[13px] text-ink-2">For one {{ recipe.product.unit === 'kg' ? 'kg' : recipe.product.unit === 'pcs' ? 'piece' : recipe.product.unit }}. Leave empty for materials it does not use. For a carton of 24, type 0.04167 or 1/24 as a decimal.</p>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="m in recipeMaterials" :key="m.id" class="flex items-center gap-3 px-3 py-2">
          <label :for="`r${m.id}`" class="min-w-0 flex-1 truncate text-sm">{{ m.name }}</label>
          <input :id="`r${m.id}`" v-model="recipe.values[m.id]" class="input h-9 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" />
          <span class="w-10 text-[13px] text-ink-3">{{ m.unit }}</span>
        </div>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="recipe = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
