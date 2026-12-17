<script setup lang="ts">
import { computed, ref } from 'vue';
import { api } from '@/api';
import { fmt, fmtMonth } from '@/format';
import Modal from '@/components/Modal.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import type { Item, Location } from './types';

// Correct one item's average cost and counted quantities for a month.
const props = defineProps<{ item: Item; month: string; locations: Location[] }>();
const emit = defineEmits<{ close: []; saved: [item: Item] }>();

const cost = ref(String(props.item.avg_cost));
const qty = ref(props.item.qty.map((q) => (q ? String(q) : '')));
const read = (s: string) => {
  const t = s.replace(/,/g, '').trim();
  return t === '' ? 0 : Number(t);
};
const ok = (n: number) => Number.isFinite(n) && n >= 0;
const costN = computed(() => (cost.value.trim() === '' ? NaN : read(cost.value)));
const qtyN = computed(() => qty.value.map(read));
const valid = computed(() => ok(costN.value) && qtyN.value.every(ok));
const total = computed(() => qtyN.value.reduce((t, q) => t + (ok(q) ? q : 0), 0));

const error = ref<string | null>(null);
const saving = ref(false);
async function save() {
  if (!valid.value) return (error.value = 'Average cost and quantities must be numbers of 0 or more.');
  saving.value = true;
  error.value = null;
  try {
    const res = await api<{ item: Item }>(`/warehouse/inventory/count/${props.month}/items/${props.item.id}`, {
      method: 'PUT',
      body: { avg_cost: costN.value, qty: qtyN.value },
    });
    emit('saved', res.item);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal :title="`${item.code} · ${fmtMonth(month)}`" @close="emit('close')">
    <p class="mb-4 text-ink-2">{{ item.name }} <span class="text-ink-3">({{ item.unit }})</span></p>
    <ErrorBox :error="error" />
    <form @submit.prevent="save">
      <div class="field">
        <label class="label" for="inv-cost">Average cost (SAR per {{ item.unit }})</label>
        <input id="inv-cost" v-model="cost" class="input tabular-nums" inputmode="decimal" required />
      </div>
      <div class="grid grid-cols-2 gap-x-3">
        <div v-for="(l, k) in locations" :key="l.id" class="field">
          <label class="label" :for="`inv-q-${l.id}`">{{ l.name }}</label>
          <input :id="`inv-q-${l.id}`" v-model="qty[k]" class="input tabular-nums" inputmode="decimal" placeholder="0" />
        </div>
      </div>
      <p class="text-[13px] text-ink-2">
        Total {{ fmt(total, 3) }} {{ item.unit }} · value {{ valid ? fmt(total * costN, 2) : '—' }} SAR
      </p>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="emit('close')">Cancel</button>
        <button class="btn" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </Modal>
</template>
