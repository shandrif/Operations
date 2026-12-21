<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import { RefreshCw } from 'lucide-vue-next';
import { fmtDate } from '@/format';
import { fmtStamp, useStock } from './stock';

// Which stock the screen shows and when it was loaded; Refresh asks the server for the latest upload.
const { data, reload, checked } = useStock();
const busy = ref(false);
async function refresh() {
  busy.value = true;
  try {
    await reload();
  } finally {
    busy.value = false;
  }
}
const time = (d: Date | null) => (d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
</script>

<template>
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <p v-if="data && data.upload" class="text-ink-2">
      Stock on <span class="font-medium text-ink">{{ fmtDate(data.upload.stock_date) }}</span>
      <span class="text-ink-3"> · uploaded {{ fmtStamp(data.upload.uploaded_at) }}{{ data.upload.uploaded_by_name ? ` by ${data.upload.uploaded_by_name}` : '' }}</span>
    </p>
    <p v-else-if="data" class="text-ink-2">
      No On Hand report yet. <RouterLink to="/d/inventory/upload" class="text-good hover:text-ink">Upload one</RouterLink>
    </p>
    <p v-else class="text-ink-3">Loading stock…</p>
    <div class="flex items-center gap-3">
      <span class="text-[13px] text-ink-3 tabular-nums">Checked {{ time(checked) }}</span>
      <button class="btn btn-quiet btn-sm gap-2" :disabled="busy" @click="refresh">
        <RefreshCw :size="14" :stroke-width="1.5" :class="busy ? 'animate-spin' : ''" />Refresh
      </button>
    </div>
  </div>
</template>
