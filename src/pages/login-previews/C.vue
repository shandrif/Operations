<script setup lang="ts">
import { Ripple } from '@/components/ui/ripple';
import { TextGenerateEffect } from '@/components/ui/text-generate-effect';
import Form from './Form.vue';
</script>
<template>
  <div class="relative min-h-screen overflow-hidden bg-[#F5EDE3]">
    <div class="absolute inset-x-0 top-0 h-[560px]">
      <Ripple :base-circle-size="150" :space-between-circle="90" :number-of-circles="8" :base-circle-opacity="0.55" circle-class="rounded-full border-good bg-good/10" />
    </div>
    <div class="relative z-10 mx-auto flex max-w-[400px] flex-col items-center px-6 pt-[150px] pb-12">
      <p class="grid size-24 place-items-center rounded-full bg-side text-[32px] font-semibold text-card shadow-[0_16px_40px_-12px_rgb(35_117_99/0.6)]"><span><span class="text-card/70">½</span>M</span></p>
      <TextGenerateEffect words="Half Million Operations" class="mt-6 text-center text-xl font-semibold text-ink" :duration="0.6" />
      <div class="card mt-10 w-full p-8"><Form /></div>
    </div>
  </div>
</template>
