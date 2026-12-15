<script setup lang="ts">
import { ParticlesBg } from '@/components/ui/particles-bg';
import { LetterPullup } from '@/components/ui/letter-pullup';
import Form from './Form.vue';
</script>
<template>
  <div class="relative grid min-h-screen overflow-hidden bg-ink lg:grid-cols-2">
    <ParticlesBg class="absolute inset-0" color="#D4B38B" :quantity="220" :staticity="40" :ease="60" />
    <div class="pointer-events-none absolute -top-1/3 -left-1/4 size-[900px] rounded-full bg-[radial-gradient(circle,rgb(132_198_178/0.18),transparent_65%)]" />
    <section class="relative z-10 hidden flex-col justify-center p-16 lg:flex">
      <p class="mb-8 text-[13px] tracking-wide text-tan">Half Million Coffee</p>
      <LetterPullup words="Operations" class="!text-left !text-[72px] !font-semibold !leading-none !text-[#F5EDE3] !drop-shadow-none" :delay="0.04" />
      <p class="mt-6 max-w-sm text-[#F5EDE3]/60">Roastery today, every department next</p>
    </section>
    <section class="relative z-10 grid place-items-center p-6">
      <div class="w-full max-w-[400px] rounded-[24px] border border-white/10 bg-[#26231e]/90 p-8 backdrop-blur"><Form dark /></div>
    </section>
  </div>
</template>
