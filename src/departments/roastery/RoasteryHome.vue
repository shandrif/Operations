<script setup lang="ts">
import { computed } from 'vue';
import Dashboard from './Dashboard.vue';
import ProductionView from './Production.vue';
import StockView from './Stock.vue';
import Orders from './Orders.vue';
import Weekly from './Weekly.vue';
import Products from './Products.vue';
import FactoryUpdates from './FactoryUpdates.vue';
import Batches from './Batches.vue';
import MaturedStock from './MaturedStock.vue';
import Packaging from './Packaging.vue';
import PackMaterials from './PackMaterials.vue';
import Samples from './Samples.vue';
import Maintenance from './Maintenance.vue';
import B2B from './B2B.vue';
import Overtime from './Overtime.vue';
import Gas from './Gas.vue';

const props = defineProps<{ section: string }>();
const views: Record<string, unknown> = { '': Dashboard, production: ProductionView, batches: Batches, stock: StockView, maturing: MaturedStock, packaging: Packaging, 'pack-stock': PackMaterials, orders: Orders, samples: Samples, maintenance: Maintenance, b2b: B2B, overtime: Overtime, gas: Gas, weekly: Weekly, updates: FactoryUpdates, products: Products };
const view = computed(() => views[props.section] ?? Dashboard);
</script>

<template>
  <component :is="view" />
</template>
