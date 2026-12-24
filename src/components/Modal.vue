<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { X } from 'lucide-vue-next';

const props = defineProps<{ title: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 animate-in fade-in duration-200" @mousedown.self="emit('close')">
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="props.title"
        class="card flex max-h-[90vh] w-full flex-col shadow-[0_8px_24px_rgba(0,0,0,0.08)] animate-in fade-in slide-in-from-bottom-2 duration-200"
        :class="wide ? 'max-w-3xl' : 'max-w-md'"
      >
        <div class="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 class="text-[17px] font-semibold">{{ props.title }}</h2>
          <button class="btn btn-quiet btn-icon btn-sm border-0" aria-label="Close" @click="emit('close')"><X :size="16" :stroke-width="1.5" /></button>
        </div>
        <div class="overflow-y-auto rounded-b-[inherit] p-5"><slot /></div>
      </div>
    </div>
  </Teleport>
</template>
