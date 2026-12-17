<script setup lang="ts">
import { ref } from 'vue';
import { api } from '@/api';
import { useLoad } from '@/load';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import NumCell from '../finance/NumCell.vue';
import { REGIONS, byRegion, type FlowWarehouse } from './types';

// Area and capacity master, and which warehouses the capacity and IN & OUT reports list.
const emit = defineEmits<{ close: []; changed: [] }>();
const { data, error, reload } = useLoad(() => api<{ warehouses: FlowWarehouse[] }>('/warehouse/flow/warehouses'));

const saveError = ref<string | null>(null);
async function patch(w: FlowWarehouse, body: Record<string, unknown>) {
  saveError.value = null;
  try {
    await api(`/warehouse/flow/warehouses/${w.id}`, { method: 'PATCH', body });
    reload();
    emit('changed');
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}

const adding = ref({ name: '', region: 'Central', in_capacity: true, in_flow: true });
const busy = ref(false);
async function add() {
  busy.value = true;
  saveError.value = null;
  try {
    await api('/warehouse/flow/warehouses', { body: adding.value });
    adding.value = { name: '', region: 'Central', in_capacity: true, in_flow: true };
    reload();
    emit('changed');
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Modal title="Warehouses" wide @close="emit('close')">
    <ErrorBox :error="error ?? saveError" />
    <p class="mb-3 text-[13px] text-ink-3">A new capacity applies to stock entered from now on; past weeks keep theirs.</p>
    <div class="overflow-x-auto">
      <table class="table min-w-[620px]">
        <thead>
          <tr><th>Warehouse</th><th class="text-right">Area (m²)</th><th class="text-right">Capacity (pallets)</th><th class="text-center">Capacity</th><th class="text-center">IN &amp; OUT</th></tr>
        </thead>
        <tbody>
          <tr v-for="w in byRegion(data?.warehouses ?? [])" :key="w.id">
            <td>{{ w.name }}<span class="ml-2 text-[13px] text-ink-3">{{ w.region }}</span></td>
            <td class="w-[120px] px-1"><NumCell :value="w.area_m2" :label="`${w.name} area`" @save="patch(w, { area_m2: $event })" /></td>
            <td class="w-[120px] px-1"><NumCell :value="w.capacity_pallets" integer :label="`${w.name} capacity`" @save="patch(w, { capacity_pallets: $event })" /></td>
            <td class="text-center"><input type="checkbox" :checked="!!w.in_capacity" :aria-label="`${w.name} on the capacity report`" @change="patch(w, { in_capacity: ($event.target as HTMLInputElement).checked })" /></td>
            <td class="text-center"><input type="checkbox" :checked="!!w.in_flow" :aria-label="`${w.name} on the IN and OUT report`" @change="patch(w, { in_flow: ($event.target as HTMLInputElement).checked })" /></td>
          </tr>
        </tbody>
      </table>
    </div>
    <form class="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4" @submit.prevent="add">
      <div class="field mb-0 flex-1"><label class="label" for="wn">New warehouse</label><input id="wn" v-model="adding.name" class="input" required maxlength="80" /></div>
      <div class="field mb-0">
        <label class="label" for="wr">Region</label>
        <select id="wr" v-model="adding.region" class="input"><option v-for="r in REGIONS" :key="r" :value="r">{{ r }}</option></select>
      </div>
      <button class="btn" :disabled="busy">Add</button>
    </form>
  </Modal>
</template>
