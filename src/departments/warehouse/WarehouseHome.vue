<script setup lang="ts">
import { computed } from 'vue';
import Dashboard from './Dashboard.vue';
import Mugs from './Mugs.vue';
import Shipments from './Shipments.vue';
import Ordering from './Ordering.vue';
import Link from './Link.vue';

const props = defineProps<{ section: string }>();
const views: Record<string, unknown> = { '': Dashboard, mugs: Mugs, shipments: Shipments, ordering: Ordering, link: Link };
const view = computed(() => views[props.section] ?? Dashboard);
</script>

<template>
  <component :is="view" />
</template>
