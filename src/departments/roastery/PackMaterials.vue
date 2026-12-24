<script setup lang="ts">
// Packaging stock: each material is linked to a warehouse item (Oracle code) and shows its usable stock in
// Production Main WH from the Warehouse's latest On Hand report (worker/pack-soh.ts). The roastery does not count it.
// Each material can list the products it packs. The roastery types its average daily consumption; days on hand is
// the stock divided by it.
import { computed, ref } from 'vue';
import { History, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate } from '@/format';
import { packDaysOnHand } from '../../../worker/packaging';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { shortName, type PackMaterial, type PackMaterialsData, type PackMove, type Product } from './types';

const { data, error, reload } = useLoad(() => api<PackMaterialsData>('/roastery/pack-materials'));
const products = useLoad(() => api<{ products: Product[] }>('/roastery/products')).data;
const productName = computed(() => new Map((products.value?.products ?? []).map((p) => [p.id, shortName(p.name)])));
const usedIds = (m: PackMaterial): number[] | 'all' => {
  try {
    const x = JSON.parse(m.used_for || '[]');
    return x === 'all' ? 'all' : Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
function usedText(m: PackMaterial) {
  const ids = usedIds(m);
  if (ids === 'all') return 'For all products';
  const names = ids.map((i) => productName.value.get(i)).filter(Boolean) as string[];
  if (!names.length) return '';
  return `For ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
}
const byText = (m: PackMove) => (m.note.startsWith('Warehouse On Hand report') ? 'Warehouse report' : (m.created_by_name ?? ''));

const showHidden = ref(false);
// Latest count per material (counts come ordered by date, then the order they were entered).
const lastCount = computed(() => {
  const last = new Map<number, PackMove>();
  for (const m of data.value?.moves ?? []) if (m.kind === 'count') last.set(m.material_id, m);
  return last;
});
const rows = computed(() => (data.value?.materials ?? []).filter((m) => m.active || showHidden.value).map((m) => ({ ...m, count: lastCount.value.get(m.id) ?? null })));
const activeMaterials = computed(() => (data.value?.materials ?? []).filter((m) => m.active));
const hiddenCount = computed(() => (data.value?.materials ?? []).length - activeMaterials.value.length);
const isLow = (r: (typeof rows.value)[number]) => !!r.count && r.low_level != null && r.count.quantity <= r.low_level;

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

// ---------- average daily consumption ----------
// Only the boxes typed in since the last save, by material id ('' = cleared).
const typed = ref<Record<number, string>>({});
const dailyUse = (m: PackMaterial) => {
  const v = typed.value[m.id];
  return v === undefined ? m.daily_use : v.trim() === '' ? null : Number(v);
};
const daysLeft = (r: (typeof rows.value)[number]) => packDaysOnHand(r.count?.quantity ?? null, dailyUse(r));
const changed = computed(() => (data.value?.materials ?? []).filter((m) => dailyUse(m) !== m.daily_use));
const useError = ref<string | null>(null);
async function saveUse() {
  busy.value = true;
  useError.value = null;
  try {
    for (const m of changed.value) await api(`/roastery/pack-materials/${m.id}`, { method: 'PATCH', body: { daily_use: dailyUse(m) } });
    await reload();
    typed.value = {};
  } catch (e) {
    useError.value = (e as Error).message;
    await reload();
  } finally {
    busy.value = false;
  }
}

// ---------- add or edit a material ----------
const material = ref<{ id: number; name: string; unit: string; low_level: string | number; note: string; active: boolean; oracle_item: string; all: boolean; used: number[] } | null>(null);
function openMaterial(m?: PackMaterial) {
  formError.value = null;
  const ids = m ? usedIds(m) : [];
  material.value = m
    ? { id: m.id, name: m.name, unit: m.unit, low_level: m.low_level ?? '', note: m.note, active: !!m.active, oracle_item: m.oracle_item, all: ids === 'all', used: ids === 'all' ? [] : ids }
    : { id: 0, name: '', unit: 'pcs', low_level: '', note: '', active: true, oracle_item: '', all: false, used: [] };
}
const saveMaterial = () =>
  run(async () => {
    const m = material.value!;
    const body = { name: m.name, unit: m.unit, low_level: m.low_level === '' ? null : Number(m.low_level), note: m.note, active: m.active, oracle_item: m.oracle_item, used_for: m.all ? 'all' : m.used };
    if (m.id) await api(`/roastery/pack-materials/${m.id}`, { method: 'PATCH', body });
    else await api('/roastery/pack-materials', { body });
  }, () => (material.value = null));

// ---------- history ----------
const history = ref<PackMaterial | null>(null);
const historyRows = computed(() => (data.value?.moves ?? []).filter((m) => m.material_id === history.value?.id).slice().reverse());
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="max-w-2xl text-ink-2">Stock comes from the Warehouse's On Hand report (Production Main WH) and updates each time they upload it</p>
      <div class="flex gap-2">
        <button class="btn btn-quiet" @click="openMaterial()"><Plus :size="16" :stroke-width="1.5" />Add material</button>
        <button v-if="rows.length" class="btn" :disabled="busy || !changed.length" @click="saveUse">{{ busy ? 'Saving…' : changed.length ? `Save (${changed.length})` : 'Saved' }}</button>
      </div>
    </div>
    <ErrorBox :error="useError" />

    <section class="card relative overflow-x-auto">
      <table class="table min-w-[860px]">
        <thead>
          <tr><th>Material</th><th class="num">Stock</th><th class="num">Avg daily consumption</th><th class="num">Days on hand</th><th>Report of</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id" :class="r.active ? '' : 'text-ink-3'">
            <td>
              <button class="text-left hover:text-good" :title="`Edit ${r.name}`" @click="openMaterial(r)">{{ r.name }}</button>
              <p v-if="r.oracle_item || usedText(r)" class="text-[13px] text-ink-3">
                <template v-if="r.oracle_item">Warehouse · {{ r.oracle_item }}</template><template v-if="r.oracle_item && usedText(r)"> · </template>{{ usedText(r) }}
              </p>
              <p v-if="r.note" class="text-[13px] text-ink-3">{{ r.note }}</p>
            </td>
            <td class="num whitespace-nowrap">
              <template v-if="r.count">
                <span class="font-medium" :class="isLow(r) ? 'text-bad' : ''">{{ fmt(r.count.quantity) }}</span>
                <span class="ml-1 text-[13px] text-ink-3">{{ r.unit }}</span>
                <span v-if="isLow(r)" class="badge badge-bad ml-2">Low</span>
              </template>
              <span v-else class="text-ink-3">Waiting for the next report</span>
            </td>
            <td class="num whitespace-nowrap">
              <input :value="typed[r.id] ?? r.daily_use ?? ''" class="input h-8 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" placeholder="—" :disabled="busy" :aria-label="`Average daily consumption of ${r.name} in ${r.unit}`" @input="typed[r.id] = ($event.target as HTMLInputElement).value" />
            </td>
            <td class="num whitespace-nowrap">
              <span v-if="daysLeft(r) != null" class="font-medium">{{ fmt(daysLeft(r)!, 1) }}</span>
              <span v-else class="text-ink-3">—</span>
            </td>
            <td class="whitespace-nowrap text-ink-2">{{ r.count ? fmtDate(r.count.date) : '' }}</td>
            <td class="w-10">
              <button class="btn btn-quiet btn-icon btn-sm" :aria-label="`Past stock of ${r.name}`" title="Past stock" @click="history = r"><History :size="16" :stroke-width="1.5" /></button>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="6" class="text-ink-3">No packaging material yet. Press Add material and give its Oracle item code.</td></tr>
        </tbody>
      </table>
    </section>
    <label v-if="hiddenCount" class="mt-3 flex items-center gap-2 text-[13px] text-ink-2"><input v-model="showHidden" type="checkbox" class="h-4 w-4 accent-ink" />Show materials not in use ({{ hiddenCount }})</label>
  </template>

  <Modal v-if="material" :title="material.id ? `Edit ${material.name}` : 'Add material'" @close="material = null">
    <form @submit.prevent="saveMaterial">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="mn">Name</label><input id="mn" v-model="material.name" class="input" required maxlength="80" placeholder="For example 250 g pouch" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="mu">Unit</label><input id="mu" v-model="material.unit" class="input" maxlength="20" placeholder="pcs" /></div>
        <div class="field"><label class="label" for="ml">Show as low at</label><input id="ml" v-model="material.low_level" class="input" type="number" min="0" step="any" placeholder="Optional" /></div>
      </div>
      <div class="field">
        <label class="label" for="mx">Oracle item code</label>
        <input id="mx" v-model="material.oracle_item" class="input w-56 font-mono uppercase" required maxlength="40" placeholder="For example PK01030043" />
        <p class="mt-1 text-[13px] text-ink-3">The stock comes from this item in the Warehouse's On Hand report</p>
      </div>
      <fieldset class="field">
        <legend class="label">Used for</legend>
        <label class="mb-2 flex items-center gap-2 text-sm"><input v-model="material.all" type="checkbox" class="h-4 w-4 accent-ink" />All products</label>
        <div v-if="!material.all" class="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
          <label v-for="p in (products?.products ?? []).filter((x) => x.active || material!.used.includes(x.id))" :key="p.id" class="flex items-center gap-2 text-[13px]">
            <input v-model="material.used" type="checkbox" :value="p.id" class="h-4 w-4 accent-ink" />{{ shortName(p.name) }}
          </label>
        </div>
      </fieldset>
      <div class="field"><label class="label" for="mo">Note</label><input id="mo" v-model="material.note" class="input" maxlength="300" placeholder="Optional, for example supplier" /></div>
      <label v-if="material.id" class="mb-4 flex items-center gap-2 text-sm"><input v-model="material.active" type="checkbox" class="h-4 w-4 accent-ink" />In use</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="material = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="history" :title="`${history.name}: past stock`" wide @close="history = null">
    <ErrorBox :error="formError" />
    <div class="relative overflow-x-auto">
      <table class="table min-w-[480px] text-[13px]">
        <thead><tr><th>Report of</th><th class="num">Stock</th><th>Source</th></tr></thead>
        <tbody>
          <tr v-for="m in historyRows" :key="m.id">
            <td class="whitespace-nowrap">{{ fmtDate(m.date) }}</td>
            <td class="num">{{ fmt(m.quantity) }}<span v-if="m.kind !== 'count'" class="text-ink-3"> (delivery, not counted)</span></td>
            <td class="text-ink-3">{{ byText(m) }}</td>
          </tr>
          <tr v-if="!historyRows.length"><td colspan="3" class="text-ink-3">No reports yet</td></tr>
        </tbody>
      </table>
    </div>
  </Modal>
</template>
