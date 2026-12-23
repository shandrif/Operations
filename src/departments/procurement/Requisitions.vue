<script setup lang="ts">
// Pending PRs: every requisition line in the latest report, longest waiting first.
import { computed } from 'vue';
import { fmt, fmtDate } from '@/format';
import { category, daysWaiting } from '../../../worker/procurement-calc';
import FilterBar from './FilterBar.vue';
import { useFilter } from './useFilter';
import { NO_BUYER, isNew, type ProcurementData } from './types';

const props = defineProps<{ data: ProcurementData }>();
defineEmits<{ changed: [] }>();
const all = computed(() => [...(props.data.pr?.rows ?? [])].sort((a, b) => a.created.localeCompare(b.created) || a.requisition.localeCompare(b.requisition) || a.line - b.line));
const { search, buyer, buyers, shown } = useFilter(() => all.value, (r) => [r.requisition, r.item, r.description, r.requester, r.location, r.category.replace(/_/g, ' ')].join(' '));
const count = computed(() => new Set(shown.value.map((r) => r.requisition)).size);
const qty = (n: number) => fmt(n, n % 1 ? 2 : 0);
</script>

<template>
  <p v-if="!data.pr" class="card px-6 py-12 text-center text-ink-2">No Pending PRs report has been uploaded yet</p>
  <template v-else>
    <FilterBar v-model:search="search" v-model:buyer="buyer" :buyers="buyers" placeholder="PR, item, requester or location">
      <p class="text-[13px] text-ink-3 tabular-nums sm:ml-auto">{{ fmt(count) }} {{ count === 1 ? 'PR' : 'PRs' }}, {{ fmt(shown.length) }} {{ shown.length === 1 ? 'line' : 'lines' }} · report of {{ fmtDate(data.pr.date) }}</p>
    </FilterBar>
    <section class="card relative overflow-x-auto">
      <table class="table min-w-[1080px]">
        <thead><tr><th>PR</th><th>Item</th><th class="num">Quantity</th><th>Requester</th><th>Buyer</th><th>Created</th><th class="num">Days waiting</th></tr></thead>
        <tbody>
          <tr v-for="(r, i) in shown" :key="i">
            <td class="whitespace-nowrap">
              {{ r.requisition }}<span v-if="isNew(data.pr, r.requisition)" class="badge badge-good ml-2">New</span>
              <p class="text-[13px] text-ink-3">Line {{ r.line }}</p>
            </td>
            <td class="max-w-[380px] py-2">
              {{ r.description }}
              <p class="text-[13px] text-ink-3"><span class="code">{{ r.item }}</span> · {{ category(r.category).slice(-2).join(', ') }}</p>
            </td>
            <td class="num whitespace-nowrap">{{ qty(r.quantity) }} <span class="text-[13px] text-ink-3">{{ r.uom }}</span></td>
            <td class="py-2">{{ r.requester }}<p class="text-[13px] text-ink-3">{{ r.location }}</p></td>
            <td class="whitespace-nowrap" :class="r.buyer ? '' : 'text-bad'">{{ r.buyer || NO_BUYER }}</td>
            <td class="whitespace-nowrap text-ink-2">{{ fmtDate(r.created) }}</td>
            <td class="num">{{ fmt(daysWaiting(r.created, data.pr.date)) }}</td>
          </tr>
          <tr v-if="!shown.length"><td colspan="7" class="text-ink-3">{{ all.length ? 'No PRs match' : 'Nothing pending in this report' }}</td></tr>
        </tbody>
      </table>
    </section>
  </template>
</template>
