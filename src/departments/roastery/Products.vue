<script setup lang="ts">
import { ref } from 'vue';
import { Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import type { Product } from './types';

const { data, error, reload } = useLoad(() => api<{ products: Product[] }>('/roastery/products'));
const blank = () => ({ id: 0, code: '', old_code: '', name: '', unit: 'kg' as Product['unit'], kg_per_unit: '' as string | number, active: true });
const form = ref<ReturnType<typeof blank> | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);

function open(p?: Product) {
  formError.value = null;
  form.value = p ? { id: p.id, code: p.code, old_code: p.old_code ?? '', name: p.name, unit: p.unit, kg_per_unit: p.kg_per_unit ?? '', active: !!p.active } : blank();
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
      <thead><tr><th>Product</th><th>Code</th><th>Old code</th><th>Counted in</th><th>Weight</th><th>Status</th><th /></tr></thead>
      <tbody>
        <tr v-for="p in data?.products" :key="p.id">
          <td :class="p.active ? '' : 'text-ink-3'">{{ p.name }}</td>
          <td class="code">{{ p.code }}</td>
          <td class="code">{{ p.old_code ?? '' }}</td>
          <td>{{ p.unit }}</td>
          <td class="text-ink-2">{{ weight(p) }}</td>
          <td><span :class="p.active ? 'badge badge-good' : 'badge'">{{ p.active ? 'In use' : 'Hidden' }}</span></td>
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
      <label v-if="form.id" class="mb-4 flex items-center gap-2 text-sm"><input v-model="form.active" type="checkbox" class="h-4 w-4 accent-ink" />Show in the production grid</label>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
