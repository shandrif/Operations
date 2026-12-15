<script setup lang="ts">
defineProps<{ title: string; sub?: string }>();
</script>

<template>
  <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <!-- The tan marker from the HM presentation template -->
      <div class="mb-3 h-1.5 w-9 rounded-full bg-tan" />
      <h1 class="text-[28px] leading-8 font-semibold">{{ title }}</h1>
      <p v-if="sub" class="mt-1 text-ink-2">{{ sub }}</p>
    </div>
    <div v-if="$slots.default" class="flex flex-wrap items-center gap-2"><slot /></div>
  </div>
</template>
