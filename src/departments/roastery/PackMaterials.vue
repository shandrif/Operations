<script setup lang="ts">
// Packaging stock: the latest count of each material. Materials linked to a warehouse item (Oracle code) are counted
// from the Warehouse's On Hand report, Production Main WH (worker/pack-soh.ts); the rest are counted by hand.
// Each material can list the products it packs.
import { computed, ref } from 'vue';
import { History, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, todayLocal } from '@/format';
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

// ---------- count: every material, or just one ----------
const count = ref<{ date: string; max: string; only: PackMaterial | null; values: Record<number, string | number> } | null>(null);
const countList = computed(() => (count.value?.only ? [count.value.only] : activeMaterials.value));
function openCount(only: PackMaterial | null = null) {
  formError.value = null;
  const today = todayLocal(); // read on each open, so a page left open overnight still gets the right day
  count.value = { date: today, max: today, only, values: {} };
}
const saveCount = () =>
  run(async () => {
    const c = count.value!;
    const filled = countList.value.filter((m) => c.values[m.id] !== '' && c.values[m.id] != null);
    if (!filled.length) throw new Error('Type at least one number.');
    // One at a time; a count already saved drops out of the form, so pressing Save again does not save it twice.
    const saved: string[] = [];
    try {
      for (const m of filled) {
        await api(`/roastery/pack-materials/${m.id}/moves`, { body: { date: c.date, quantity: Number(c.values[m.id]), note: '' } });
        delete c.values[m.id];
        saved.push(m.name);
      }
    } catch (e) {
      if (!saved.length) throw e;
      await reload(); // show the counts that did save
      throw new Error(`Saved ${saved.join(', ')}. The rest did not save: ${(e as Error).message} Press Save again for the boxes still filled in.`);
    }
  }, () => (count.value = null));

// ---------- history ----------
const history = ref<PackMaterial | null>(null);
const historyRows = computed(() => (data.value?.moves ?? []).filter((m) => m.material_id === history.value?.id).slice().reverse());
const removeMove = (id: number) => {
  if (!confirm('Delete this count?')) return;
  run(() => api(`/roastery/pack-moves/${id}`, { method: 'DELETE' }), () => {});
};
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="max-w-2xl text-ink-2">Materials with a warehouse code update from the Warehouse's On Hand report (Production Main WH) each time it is uploaded. Count the rest by hand.</p>
      <div class="flex flex-wrap items-center gap-2">
        <button class="btn btn-quiet" @click="openMaterial()"><Plus :size="16" :stroke-width="1.5" />Add material</button>
        <button v-if="activeMaterials.length" class="btn" @click="openCount()">Count stock</button>
      </div>
    </div>

    <section class="card relative overflow-x-auto">
      <table class="table min-w-[560px]">
        <thead>
          <tr><th>Material</th><th class="num">Stock</th><th>Counted on</th><th>By</th><th /></tr>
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
              <span v-else class="text-ink-3">Not counted</span>
            </td>
            <td class="whitespace-nowrap text-ink-2">{{ r.count ? fmtDate(r.count.date) : '' }}</td>
            <td class="text-ink-3">{{ r.count ? byText(r.count) : '' }}</td>
            <td>
              <div class="flex items-center justify-end gap-1">
              <button class="btn btn-quiet btn-sm" @click="openCount(r)">Count</button>
              <button class="btn btn-quiet btn-icon btn-sm" :aria-label="`Past counts of ${r.name}`" title="Past counts" @click="history = r"><History :size="16" :stroke-width="1.5" /></button>
              </div>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="5" class="text-ink-3">No packaging material yet. Press Add material for pouches, labels, valves, cartons and so on.</td></tr>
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
        <input id="mx" v-model="material.oracle_item" class="input w-56 font-mono uppercase" maxlength="40" placeholder="Optional, for example PK01030043" />
        <p class="mt-1 text-[13px] text-ink-3">With a code, the stock comes from the Warehouse's On Hand report</p>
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

  <Modal v-if="count" :title="count.only ? `Count ${count.only.name}` : 'Count stock'" @close="count = null">
    <form @submit.prevent="saveCount">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="cd">Date</label><input id="cd" v-model="count.date" class="input w-44" type="date" :max="count.max" required /></div>
      <p v-if="!count.only" class="mb-3 text-[13px] text-ink-2">Type how many you have. Leave a box empty to skip it.</p>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="m in countList" :key="m.id" class="flex items-center gap-3 px-3 py-2">
          <div class="min-w-0 flex-1">
            <label :for="`c${m.id}`" class="block truncate text-sm">{{ m.name }}</label>
            <p class="text-[13px] text-ink-3">{{ lastCount.get(m.id) ? `Last: ${fmt(lastCount.get(m.id)!.quantity)} on ${fmtDate(lastCount.get(m.id)!.date)}` : 'Not counted yet' }}</p>
          </div>
          <input :id="`c${m.id}`" v-model="count.values[m.id]" class="input h-9 w-28 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" :required="!!count.only" />
          <span class="w-10 text-[13px] text-ink-3">{{ m.unit }}</span>
        </div>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="count = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="history" :title="`${history.name}: past counts`" wide @close="history = null">
    <ErrorBox :error="formError" />
    <div class="relative overflow-x-auto">
      <table class="table min-w-[480px] text-[13px]">
        <thead><tr><th>Date</th><th class="num">Count</th><th>By</th><th>Note</th><th /></tr></thead>
        <tbody>
          <tr v-for="m in historyRows" :key="m.id">
            <td class="whitespace-nowrap">{{ fmtDate(m.date) }}</td>
            <td class="num">{{ fmt(m.quantity) }}<span v-if="m.kind !== 'count'" class="text-ink-3"> (delivery, not counted)</span></td>
            <td class="text-ink-3">{{ byText(m) }}</td>
            <td class="text-ink-2">{{ m.note }}</td>
            <td class="w-10"><button class="btn btn-quiet btn-icon btn-sm border-0" :aria-label="`Delete entry on ${fmtDate(m.date)}`" :disabled="busy" @click="removeMove(m.id)"><Trash2 :size="16" :stroke-width="1.5" /></button></td>
          </tr>
          <tr v-if="!historyRows.length"><td colspan="5" class="text-ink-3">No counts yet</td></tr>
        </tbody>
      </table>
    </div>
  </Modal>
</template>
