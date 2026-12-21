<script setup lang="ts">
import { computed, ref } from 'vue';
import { Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { toItemUnit } from '../../../worker/maturing';
import type { Product, Stock } from './types';

const { data, error, reload } = useLoad(() => api<{ products: Product[] }>('/roastery/products'));
// Roasted stock items a product can be linked to, for the 14-day maturing count.
const stock = useLoad(() => api<Stock>('/roastery/stock'));
const roastedItems = computed(() => {
  const groups = new Map((stock.data.value?.groups ?? []).filter((g) => g.kind === 'roasted').map((g) => [g.id, g]));
  return (stock.data.value?.items ?? []).filter((i) => groups.has(i.group_id)).map((i) => ({ id: i.id, name: i.name, active: i.active, unit: groups.get(i.group_id)!.unit }));
});
const itemName = (id: number | null) => roastedItems.value.find((i) => i.id === id)?.name ?? '';
const blank = () => ({ id: 0, code: '', old_code: '', name: '', unit: 'kg' as Product['unit'], kg_per_unit: '' as string | number, active: true, stock_item_id: null as number | null, b2b: false });
const form = ref<ReturnType<typeof blank> | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);

function open(p?: Product) {
  formError.value = null;
  form.value = p ? { id: p.id, code: p.code, old_code: p.old_code ?? '', name: p.name, unit: p.unit, kg_per_unit: p.kg_per_unit ?? '', active: !!p.active, stock_item_id: p.stock_item_id, b2b: !!p.b2b } : blank();
}
async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const f = form.value!;
    const body = { ...f, kg_per_unit: f.kg_per_unit === '' ? null : Number(f.kg_per_unit) };
    if (f.id) await api(`/roastery/products/${f.id}`, { method: 'PATCH', body });
    else await api('/roastery/products', { body });
    form.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
// Only items whose unit this product's quantity can be turned into.
const linkable = computed(() => {
  const f = form.value;
  if (!f) return [];
  const kg = f.unit === 'kg' ? 1 : f.kg_per_unit === '' ? null : Number(f.kg_per_unit);
  // The current link always stays in the list, so a half-typed weight never unlinks the product; a warning shows instead.
  return roastedItems.value.filter((i) => i.id === f.stock_item_id || (i.active && toItemUnit(1, { unit: f.unit, kg_per_unit: kg }, i.unit) != null));
});
const linkMisfit = computed(() => {
  const f = form.value;
  const it = f && roastedItems.value.find((i) => i.id === f.stock_item_id);
  if (!f || !it) return null;
  const kg = f.unit === 'kg' ? 1 : f.kg_per_unit === '' ? null : Number(f.kg_per_unit);
  return toItemUnit(1, { unit: f.unit, kg_per_unit: kg }, it.unit) == null ? `${it.name} is counted in ${it.unit}. Set the weight of one, or choose another item.` : null;
});
const weight = (p: Product) => (p.unit === 'kg' ? '1 kg' : p.kg_per_unit ? `${p.kg_per_unit * 1000} g` : 'Not counted in tons');
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">Products in the production grid. Hidden products keep their history.</p>
    <button class="btn" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add product</button>
  </div>
  <div class="card overflow-x-auto">
    <table class="table">
      <thead><tr><th>Product</th><th>Code</th><th>Old code</th><th>Counted in</th><th>Weight</th><th>Roasted stock item</th><th>Status</th><th /></tr></thead>
      <tbody>
        <tr v-for="p in data?.products" :key="p.id">
          <td :class="p.active ? '' : 'text-ink-3'">{{ p.name }}</td>
          <td class="code">{{ p.code }}</td>
          <td class="code">{{ p.old_code ?? '' }}</td>
          <td>{{ p.unit }}</td>
          <td class="text-ink-2">{{ weight(p) }}</td>
          <td :class="p.stock_item_id ? '' : 'text-ink-3'">{{ p.stock_item_id ? itemName(p.stock_item_id) : 'Not linked' }}</td>
          <td class="whitespace-nowrap"><span :class="p.active ? 'badge badge-good' : 'badge'">{{ p.active ? 'In use' : 'Hidden' }}</span><span v-if="p.b2b" class="badge badge-tan ml-1">B2B</span></td>
          <td class="text-right"><button class="btn btn-quiet btn-sm" @click="open(p)">Edit</button></td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="form" :title="form.id ? 'Edit product' : 'Add product'" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="pn">Name</label><input id="pn" v-model="form.name" class="input" required maxlength="120" /></div>
      <div v-if="!form.id" class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="pc">Code</label><input id="pc" v-model="form.code" class="input font-mono" required maxlength="40" /></div>
        <div class="field"><label class="label" for="po">Old code</label><input id="po" v-model="form.old_code" class="input font-mono" maxlength="40" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div class="field">
          <label class="label" for="pu">Counted in</label>
          <select id="pu" v-model="form.unit" class="input"><option value="kg">kg</option><option value="pcs">pieces</option><option value="L">litres</option></select>
        </div>
        <div v-if="form.unit !== 'kg'" class="field">
          <label class="label" for="pw">Weight of one, in kg</label>
          <input id="pw" v-model="form.kg_per_unit" class="input" type="number" min="0" step="any" placeholder="0.25" />
          <span class="hint">Empty: not counted in tons</span>
        </div>
      </div>
      <div class="field">
        <label class="label" for="ps">Roasted stock item</label>
        <select id="ps" v-model="form.stock_item_id" class="input">
          <option :value="null">Not linked</option>
          <option v-for="i in linkable" :key="i.id" :value="i.id">{{ i.name }} ({{ i.unit }})</option>
        </select>
        <span v-if="linkMisfit" class="text-xs text-bad">{{ linkMisfit }}</span>
        <span v-else class="hint">What this product fills in Stock on hand. Its production then shows as unmatured there for 14 days.</span>
      </div>
      <label v-if="form.id" class="mb-2 flex items-center gap-2 text-sm"><input v-model="form.active" type="checkbox" class="h-4 w-4 accent-ink" />Show in the production grid</label>
      <label class="mb-4 flex items-center gap-2 text-sm"><input v-model="form.b2b" type="checkbox" class="h-4 w-4 accent-ink" />B2B item: show it in the B2B tab, pieces required against completed each month</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
