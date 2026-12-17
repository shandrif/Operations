<script setup lang="ts">
import { computed } from 'vue';
import Dashboard from './Dashboard.vue';
import ProductionView from './Production.vue';
import StockView from './Stock.vue';
import Orders from './Orders.vue';
import Weekly from './Weekly.vue';
import Products from './Products.vue';
import FactoryUpdates from './FactoryUpdates.vue';

const props = defineProps<{ section: string }>();
const views: Record<string, unknown> = { '': Dashboard, production: ProductionView, stock: StockView, orders: Orders, weekly: Weekly, updates: FactoryUpdates, products: Products };
const view = computed(() => views[props.section] ?? Dashboard);
</script>

<template>
  <component :is="view" />
</template>
