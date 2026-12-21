<script setup lang="ts">
import { computed } from 'vue';
import StockOnHand from './StockOnHand.vue';
import Mugs from './Mugs.vue';
import UploadReport from './UploadReport.vue';

const props = defineProps<{ section: string }>();
const views: Record<string, unknown> = { '': StockOnHand, mugs: Mugs, upload: UploadReport };
const view = computed(() => views[props.section] ?? StockOnHand);
</script>

<template>
  <component :is="view" />
</template>
