<script setup lang="ts">
import { SilkBackground } from '@/components/ui/bg-silk';
import Form from './Form.vue';
</script>
<template>
  <div class="relative grid min-h-screen place-items-center overflow-hidden p-6">
    <SilkBackground class="absolute inset-0" :speed="0.6" />
    <div class="pointer-events-none absolute inset-0 bg-[#2b8a74] mix-blend-color" />
    <div class="pointer-events-none absolute inset-0 bg-[#2b8a74]/25 mix-blend-screen" />
    <div class="relative z-10 w-full max-w-[420px]">
      <div class="mb-6 flex items-center justify-center gap-3 text-card">
        <span class="text-[30px] font-semibold leading-none"><span class="text-card/70">½</span>M</span>
        <span class="h-6 w-px bg-card/40" />
        <span class="text-sm">Half Million Operations</span>
      </div>
      <div class="rounded-[24px] bg-card p-8 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]"><Form /></div>
    </div>
  </div>
</template>
