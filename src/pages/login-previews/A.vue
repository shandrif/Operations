<script setup lang="ts">
import { FlickeringGrid } from '@/components/ui/flickering-grid';
import { LetterPullup } from '@/components/ui/letter-pullup';
import Form from './Form.vue';
</script>
<template>
  <div class="grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
    <section class="relative hidden overflow-hidden bg-side p-12 text-card lg:flex lg:flex-col lg:justify-between">
      <FlickeringGrid class="absolute inset-0 size-full" :square-size="5" :grid-gap="7" :flicker-chance="0.25" color="rgb(245, 237, 227)" :max-opacity="0.28" />
      <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_30%_80%,rgb(35_117_99)_20%,transparent_70%)]" />
      <p class="relative text-[28px] font-semibold leading-none"><span class="text-card/70">½</span>M</p>
      <div class="relative">
        <LetterPullup words="Every batch, every bean" class="!text-left !text-[44px] !font-semibold !leading-[1.1] !text-card !drop-shadow-none" :delay="0.03" />
        <LetterPullup words="in one place" class="!text-left !text-[44px] !font-semibold !leading-[1.1] !text-[#bfe1d6] !drop-shadow-none" :delay="0.03" />
        <p class="mt-6 max-w-sm text-side-muted">Half Million Operations: production, stock, orders and reports for each department</p>
      </div>
    </section>
    <section class="grid place-items-center bg-page p-8">
      <div class="w-full max-w-[380px]"><Form /></div>
    </section>
  </div>
</template>
