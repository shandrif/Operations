<script setup lang="ts">
// Sign-in backdrop: slow teal silk (Inspira bg-silk) behind one white card.
// The shader is greyscale; two blend layers tint it HM teal. Plain teal shows if WebGL is unavailable.
import { SilkBackground } from '@/components/ui/bg-silk';

const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

<template>
  <div class="relative grid min-h-screen place-items-center overflow-hidden bg-side p-6">
    <SilkBackground class="absolute inset-0" :speed="still ? 0 : 0.6" aria-hidden="true" />
    <div class="pointer-events-none absolute inset-0 bg-[#2b8a74] mix-blend-color" />
    <div class="pointer-events-none absolute inset-0 bg-[#2b8a74]/25 mix-blend-screen" />
    <div class="enter relative z-10 w-full max-w-[420px]">
      <div class="mb-6 flex items-center justify-center gap-3 text-card">
        <span class="text-[30px] leading-none font-semibold"><span class="text-card/70">½</span>M</span>
        <span class="h-6 w-px bg-card/40" />
        <span class="text-sm">Half Million Operations</span>
      </div>
      <div class="rounded-[24px] bg-card p-6 sm:p-8 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.enter { animation: enter 600ms var(--ease-hm) both; }
@keyframes enter { from { opacity: 0; transform: translateY(8px); } }
@media (prefers-reduced-motion: reduce) { .enter { animation: none; } }
</style>
