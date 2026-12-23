<script setup lang="ts">
import { NO_BUYER, NONE } from './types';

defineProps<{ buyers: string[]; placeholder: string }>();
const search = defineModel<string>('search', { required: true });
const buyer = defineModel<string>('buyer', { required: true });
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <input v-model="search" type="search" class="input w-full sm:w-72" :placeholder="placeholder" aria-label="Search" />
    <select v-model="buyer" class="input w-full sm:w-52" aria-label="Buyer">
      <option value="">All buyers</option>
      <option v-for="b in buyers" :key="b" :value="b || NONE">{{ b || NO_BUYER }}</option>
    </select>
    <slot />
  </div>
</template>
