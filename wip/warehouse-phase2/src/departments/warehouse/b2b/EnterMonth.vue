<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api } from '@/api';
import Modal from '@/components/Modal.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import { MONTHS, fromInput, monthKey, toInput, type B2BData, type Fig } from './types';

// Type one month of the ERP's B2B report: qty and net sales per customer, or per product. Each row saves when you
// leave it, so a half-typed month is never lost.
type Kind = 'customer' | 'product';
const props = defineProps<{ data: B2BData; month: string; editableTo: string }>();
const emit = defineEmits<{ close: []; saved: [kind: Kind, id: number, month: string, fig: Fig | null] }>();

const month = ref(props.month);
const kind = ref<Kind>('customer');
const items = computed(() => (kind.value === 'customer' ? props.data.customers : props.data.products).filter((x) => x.active));
const figs = computed(() => (kind.value === 'customer' ? props.data.customer_months : props.data.product_months));

interface Row { qty: string; sales: string; note: string }
const rows = ref<Record<number, Row>>({});
function fill() {
  const next: Record<number, Row> = {};
  for (const it of items.value) {
    const f = figs.value.find((x) => x.id === it.id && x.month === month.value);
    next[it.id] = { qty: toInput(f?.qty), sales: toInput(f?.net_sales), note: f?.note ?? '' };
  }
  rows.value = next;
}
watch([month, kind], fill, { immediate: true });

const error = ref<string | null>(null);
const saved = ref<number | null>(null);
async function save(id: number, name: string) {
  const r = rows.value[id];
  const qty = fromInput(r.qty);
  const sales = fromInput(r.sales);
  error.value = null;
  if (qty === 'bad' || (typeof qty === 'number' && !Number.isInteger(qty))) return (error.value = `${name}: quantity must be a whole number, or blank.`);
  if (sales === 'bad') return (error.value = `${name}: net sales must be a number, or blank.`);
  try {
    const res = await api<{ month: Fig | null }>(`/warehouse/b2b/${kind.value}s/${id}/months/${month.value}`, {
      method: 'PUT',
      body: { qty, net_sales: sales, note: r.note },
    });
    emit('saved', kind.value, id, month.value, res.month);
    saved.value = id;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
const months = computed(() => MONTHS.map((m, i) => ({ key: monthKey(props.data.year, i), label: `${m} ${props.data.year}` })).filter((m) => m.key <= props.editableTo));
</script>

<template>
  <Modal :title="`Enter B2B figures`" wide @close="emit('close')">
    <div class="mb-4 flex flex-wrap items-end gap-3">
      <div>
        <label class="label mb-1.5 block" for="b2b-month">Month</label>
        <select id="b2b-month" v-model="month" class="input h-9 w-40 text-sm">
          <option v-for="m in months" :key="m.key" :value="m.key">{{ m.label }}</option>
        </select>
      </div>
      <div class="flex gap-1" role="group" aria-label="Enter by">
        <button v-for="k in (['customer', 'product'] as const)" :key="k" type="button" class="btn btn-sm" :class="kind === k ? '' : 'btn-quiet'" :aria-pressed="kind === k" @click="kind = k">
          By {{ k }}
        </button>
      </div>
    </div>
    <p class="hint mb-3">Copy the month from the ERP report. Use a minus for returns and credit notes. Each row saves when you leave it.</p>
    <ErrorBox :error="error" />
    <table class="table">
      <thead>
        <tr>
          <th>{{ kind === 'customer' ? 'Customer' : 'Product' }}</th>
          <th class="text-right">Qty</th>
          <th class="text-right">Net sales (SAR)</th>
          <th>Note</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="it in items" :key="`${kind}${it.id}`" :class="saved === it.id ? 'bg-good-soft/50' : ''">
          <td class="text-[13px]">{{ it.name }}</td>
          <td class="px-1"><input v-model="rows[it.id].qty" class="input h-9 w-[90px] px-2 text-right tabular-nums" inputmode="numeric" :aria-label="`${it.name} quantity`" @change="save(it.id, it.name)" /></td>
          <td class="px-1"><input v-model="rows[it.id].sales" class="input h-9 w-[130px] px-2 text-right tabular-nums" inputmode="decimal" :aria-label="`${it.name} net sales`" @change="save(it.id, it.name)" /></td>
          <td class="px-1"><input v-model="rows[it.id].note" class="input h-9 min-w-[140px] px-2 text-sm" maxlength="500" :aria-label="`${it.name} note`" @change="save(it.id, it.name)" /></td>
        </tr>
      </tbody>
    </table>
    <div class="mt-4 flex justify-end"><button class="btn" @click="emit('close')">Done</button></div>
  </Modal>
</template>
