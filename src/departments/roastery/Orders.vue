<script setup lang="ts">
import { computed, ref } from 'vue';
import { Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { STATUS_LABEL, type Order, type Stock } from './types';

const { data, error, reload } = useLoad(() => api<{ orders: Order[] }>('/roastery/orders'));
const stock = useLoad(() => api<Stock>('/roastery/stock'));
const greenGroups = computed(() => (stock.data.value?.groups ?? []).filter((g) => g.kind === 'green'));
const showAll = ref(false);
const orders = computed(() => (data.value?.orders ?? []).filter((o) => showAll.value || o.status === 'ordered' || o.status === 'on_the_way'));

const blank = () => ({ id: 0, group_id: '' as number | '', description: '', supplier: '', containers: '' as number | '', eta: '', status: 'ordered' as Order['status'], note: '' });
const form = ref<ReturnType<typeof blank> | null>(null);
const formError = ref<string | null>(null);
const busy = ref(false);

function open(o?: Order) {
  formError.value = null;
  form.value = o
    ? { id: o.id, group_id: o.group_id ?? '', description: o.description, supplier: o.supplier, containers: o.containers ?? '', eta: o.eta ?? '', status: o.status, note: o.note }
    : blank();
}
async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const f = form.value!;
    const body = { ...f, group_id: f.group_id || null, containers: f.containers === '' ? null : f.containers, eta: f.eta || null };
    if (f.id) await api(`/roastery/orders/${f.id}`, { method: 'PATCH', body });
    else await api('/roastery/orders', { body });
    form.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const badge = (s: Order['status']) => (s === 'arrived' ? 'badge badge-good' : s === 'cancelled' ? 'badge' : 'badge badge-tan');
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <label class="flex items-center gap-2 text-sm text-ink-2"><input v-model="showAll" type="checkbox" class="h-4 w-4 accent-ink" />Show arrived and cancelled</label>
    <button class="btn" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add order</button>
  </div>
  <div class="card overflow-x-auto">
    <p v-if="!orders.length" class="p-5 text-ink-3">No open orders</p>
    <table v-else class="table">
      <thead><tr><th>Order</th><th>For</th><th>Supplier</th><th class="num">Containers</th><th>ETA</th><th>Status</th><th /></tr></thead>
      <tbody>
        <tr v-for="o in orders" :key="o.id">
          <td><p>{{ o.description }}</p><p v-if="o.note" class="text-[13px] text-ink-3">{{ o.note }}</p></td>
          <td class="text-ink-2">{{ o.group_name ?? '—' }}</td>
          <td class="text-ink-2">{{ o.supplier || '—' }}</td>
          <td class="num">{{ fmt(o.containers) }}</td>
          <td class="whitespace-nowrap">{{ fmtDate(o.eta) }}</td>
          <td><span :class="badge(o.status)">{{ STATUS_LABEL[o.status] }}</span></td>
          <td class="text-right"><button class="btn btn-quiet btn-sm" @click="open(o)">Edit</button></td>
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="form" :title="form.id ? 'Edit order' : 'Add order'" @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="od">Order</label><input id="od" v-model="form.description" class="input" required maxlength="200" placeholder="5 containers Lobo" /></div>
      <div class="field">
        <label class="label" for="og">For</label>
        <select id="og" v-model="form.group_id" class="input">
          <option value="">—</option>
          <option v-for="g in greenGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
        </select>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div class="field"><label class="label" for="os">Supplier</label><input id="os" v-model="form.supplier" class="input" maxlength="120" /></div>
        <div class="field"><label class="label" for="oc">Containers</label><input id="oc" v-model="form.containers" class="input" type="number" min="0" step="any" /></div>
        <div class="field"><label class="label" for="oe">ETA</label><input id="oe" v-model="form.eta" class="input" type="date" /></div>
        <div class="field">
          <label class="label" for="ost">Status</label>
          <select id="ost" v-model="form.status" class="input">
            <option v-for="(label, key) in STATUS_LABEL" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
      </div>
      <div class="field"><label class="label" for="on">Note</label><input id="on" v-model="form.note" class="input" maxlength="500" placeholder="Optional" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
