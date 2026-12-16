<script setup lang="ts">
import { computed, ref } from 'vue';
import { Copy, Check } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmtDateTime } from '@/api';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';

const { data, error, reload } = useLoad(() => api<{ link: { token: string; created_at: string } | null }>('/warehouse/link'));
const url = computed(() => (data.value?.link ? `${location.origin}/count/${data.value.link.token}` : ''));
const message = computed(
  () => `HM Operations: daily warehouse count\n\nOpen this link every day, choose your warehouse and enter the mug count and today's shipments:\n${url.value}\n\nNo sign-in needed. Please don't share it outside the warehouse team.`,
);

const busy = ref(false);
const actionError = ref<string | null>(null);
const confirming = ref(false);
async function create() {
  busy.value = true;
  actionError.value = null;
  try {
    await api('/warehouse/link', { method: 'POST' });
    confirming.value = false;
    reload();
  } catch (e) {
    actionError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

const copied = ref(false);
async function copy() {
  await navigator.clipboard.writeText(url.value);
  copied.value = true;
  setTimeout(() => (copied.value = false), 2000);
}
</script>

<template>
  <ErrorBox :error="error ?? actionError" />
  <div v-if="data" class="card card-pad max-w-2xl">
    <template v-if="data.link">
      <h2 class="mb-1 text-[17px] font-semibold">Count link for the warehouse team</h2>
      <p class="mb-4 text-ink-2">Anyone with this link can enter mug counts and shipments, without signing in. Each entry is saved with the name they type.</p>
      <div class="mb-4 flex items-center gap-2">
        <input :value="url" class="input font-mono text-[13px]" readonly aria-label="Count link" @focus="($event.target as HTMLInputElement).select()" />
        <button class="btn btn-quiet shrink-0" @click="copy">
          <component :is="copied ? Check : Copy" :size="16" :stroke-width="1.5" />{{ copied ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <a class="btn" :href="`https://wa.me/?text=${encodeURIComponent(message)}`" target="_blank" rel="noopener">Share on WhatsApp</a>
        <a class="btn btn-quiet" :href="url" target="_blank" rel="noopener">Open the link</a>
      </div>
      <div class="mt-6 border-t border-line pt-4">
        <p class="text-[13px] text-ink-3">Made {{ fmtDateTime(data.link.created_at) }}. If the link reaches someone outside the team, replace it. The old link stops working at once.</p>
        <button class="mt-2 text-[13px] text-bad hover:text-ink" @click="confirming = true">Replace link</button>
      </div>
    </template>
    <template v-else>
      <h2 class="mb-1 text-[17px] font-semibold">Make the count link</h2>
      <p class="mb-4 text-ink-2">The warehouse team opens it every day, chooses their warehouse and enters the mug count and shipments. No sign-in needed.</p>
      <button class="btn" :disabled="busy" @click="create">{{ busy ? 'Making…' : 'Make link' }}</button>
    </template>
  </div>

  <Modal v-if="confirming" title="Replace the count link" @close="confirming = false">
    <p class="mb-2 text-ink-2">The current link stops working straight away. Send the new one to the warehouse team.</p>
    <div class="mt-5 flex justify-end gap-2">
      <button class="btn btn-quiet" @click="confirming = false">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="create">{{ busy ? 'Replacing…' : 'Replace link' }}</button>
    </div>
  </Modal>
</template>
