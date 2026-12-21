<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import InvBar from './InvBar.vue';
import ItemCard from './ItemCard.vue';
const Home = defineAsyncComponent(() => import('./Home.vue'));
const ItemStatus = defineAsyncComponent(() => import('./ItemStatus.vue'));
const Stock = defineAsyncComponent(() => import('./Stock.vue'));
const StockOnHand = defineAsyncComponent(() => import('./StockOnHand.vue'));
const Mugs = defineAsyncComponent(() => import('./Mugs.vue'));
const Decisions = defineAsyncComponent(() => import('./Decisions.vue'));
const Campaigns = defineAsyncComponent(() => import('./Campaigns.vue'));
const ActionPlan = defineAsyncComponent(() => import('./ActionPlan.vue'));
const Assistant = defineAsyncComponent(() => import('./Assistant.vue'));
const PurchaseRequests = defineAsyncComponent(() => import('./PurchaseRequests.vue'));
const DeliveryPlans = defineAsyncComponent(() => import('./DeliveryPlans.vue'));
const Dispatch = defineAsyncComponent(() => import('./Dispatch.vue'));
const Aging = defineAsyncComponent(() => import('./Aging.vue'));
const Finance = defineAsyncComponent(() => import('./Finance.vue'));
const Sales = defineAsyncComponent(() => import('./Sales.vue'));
const UploadReport = defineAsyncComponent(() => import('./UploadReport.vue'));
const Settings = defineAsyncComponent(() => import('./Settings.vue'));

defineOptions({ inheritAttrs: false }); // the department page passes `department`, which these screens do not need
const props = defineProps<{ section: string }>();
const views: Record<string, unknown> = { '': Home, 'items': ItemStatus, 'stock': Stock, 'soh': StockOnHand, 'mugs': Mugs, 'decisions': Decisions, 'campaigns': Campaigns, 'action': ActionPlan, 'assistant': Assistant, 'pr': PurchaseRequests, 'plans': DeliveryPlans, 'dispatch': Dispatch, 'aging': Aging, 'finance': Finance, 'sales': Sales, 'upload': UploadReport, 'settings': Settings };
const view = computed(() => views[props.section] ?? Home);
</script>

<template>
  <InvBar />
  <component :is="view" />
  <ItemCard />
</template>
