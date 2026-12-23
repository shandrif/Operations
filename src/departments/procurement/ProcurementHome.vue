<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api } from '@/api';
import { useLoad } from '@/load';
import ErrorBox from '@/components/ErrorBox.vue';
import Dashboard from './Dashboard.vue';
import Requisitions from './Requisitions.vue';
import PurchaseOrders from './PurchaseOrders.vue';
import Uploads from './Uploads.vue';
import Meetings from './Meetings.vue';
import type { ProcurementData } from './types';

const props = defineProps<{ section: string }>();
const { data, error, reload } = useLoad(() => api<ProcurementData>('/procurement'));
const views: Record<string, unknown> = { '': Dashboard, prs: Requisitions, pos: PurchaseOrders, meetings: Meetings, uploads: Uploads };
const view = computed(() => views[props.section] ?? Dashboard);
</script>

<template>
  <ErrorBox :error="error" />
  <template v-if="data">
    <div v-if="!data.uploads.length && !['uploads', 'meetings'].includes(section)" class="card px-6 py-12 text-center">
      <h2 class="text-[17px] font-semibold">No reports yet</h2>
      <p class="mx-auto mt-2 mb-5 max-w-md text-ink-2">Upload this week's Pending PRs and Pending POs exports from Oracle and the dashboard fills in.</p>
      <RouterLink to="/d/procurement/uploads" class="btn">Upload reports</RouterLink>
    </div>
    <component :is="view" v-else :data="data" @changed="reload" />
  </template>
</template>
