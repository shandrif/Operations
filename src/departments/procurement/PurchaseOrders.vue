<script setup lang="ts">
// Pending POs: every order in the latest report, longest waiting or largest first.
import { computed, ref } from 'vue';
import { fmt, fmtDate } from '@/format';
import { daysWaiting, sarTotal, toSar } from '../../../worker/procurement-calc';
import FilterBar from './FilterBar.vue';
import { useFilter } from './useFilter';
import { NO_BUYER, isNew, type ProcurementData } from './types';

const props = defineProps<{ data: ProcurementData }>();
defineEmits<{ changed: [] }>();
const sort = ref<'oldest' | 'largest'>('oldest');
const all = computed(() =>
  [...(props.data.po?.rows ?? [])].sort((a, b) => (sort.value === 'largest' ? (toSar(b) ?? 0) - (toSar(a) ?? 0) : a.created.localeCompare(b.created) || a.order_no.localeCompare(b.order_no))),
);
const { search, buyer, buyers, shown } = useFilter(() => all.value, (r) => [r.order_no, r.requisition, r.supplier, r.description].join(' '));
const total = computed(() => sarTotal(shown.value));
const money = (n: number) => fmt(n, n % 1 ? 2 : 0);
</script>

<template>
  <p v-if="!data.po" class="card px-6 py-12 text-center text-ink-2">No Pending POs report has been uploaded yet</p>
  <template v-else>
    <FilterBar v-model:search="search" v-model:buyer="buyer" :buyers="buyers" placeholder="PO, PR, supplier or description">
      <select v-model="sort" class="input w-full sm:w-52" aria-label="Order of the list">
        <option value="oldest">Longest waiting first</option>
        <option value="largest">Largest value first</option>
      </select>
      <p class="text-[13px] text-ink-3 tabular-nums sm:ml-auto">
        {{ fmt(shown.length) }} {{ shown.length === 1 ? 'PO' : 'POs' }}, {{ fmt(total.sar) }} SAR<template v-for="o in total.other" :key="o.currency"> + {{ money(o.amount) }} {{ o.currency }}</template> · report of {{ fmtDate(data.po.date) }}
      </p>
    </FilterBar>
    <section class="card relative overflow-x-auto">
      <table class="table min-w-[1080px]">
        <thead><tr><th>PO</th><th>Supplier</th><th class="num">Value</th><th>Buyer</th><th>PR</th><th>Created</th><th class="num">Days waiting</th></tr></thead>
        <tbody>
          <tr v-for="r in shown" :key="r.order_no">
            <td class="whitespace-nowrap">
              {{ r.order_no }}<span v-if="isNew(data.po, r.order_no)" class="badge badge-good ml-2">New</span>
              <p class="text-[13px] text-ink-3">{{ r.status }}</p>
            </td>
            <td class="max-w-[440px] py-2">{{ r.supplier }}<p class="line-clamp-2 text-[13px] text-ink-3" :title="r.description">{{ r.description }}</p></td>
            <td class="num whitespace-nowrap">
              {{ money(r.amount) }} <span class="text-[13px] text-ink-3">{{ r.currency }}</span>
              <p v-if="r.currency !== 'SAR' && toSar(r) != null" class="text-[13px] text-ink-3">{{ fmt(toSar(r)) }} SAR</p>
            </td>
            <td class="whitespace-nowrap" :class="r.buyer ? '' : 'text-bad'">{{ r.buyer || NO_BUYER }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ r.requisition }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ fmtDate(r.created) }}</td>
            <td class="num">{{ fmt(daysWaiting(r.created, data.po.date)) }}</td>
          </tr>
          <tr v-if="!shown.length"><td colspan="7" class="text-ink-3">{{ all.length ? 'No POs match' : 'Nothing pending in this report' }}</td></tr>
        </tbody>
      </table>
    </section>
  </template>
</template>
