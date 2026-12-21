<script setup lang="ts">
import { computed } from 'vue';
import { RefreshCw, Upload } from 'lucide-vue-next';
import { RouterLink } from 'vue-router';
import { fmtDate } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { setRole, useEngine } from './engine';

// Top of every Inventory screen: which data it shows, Refresh, the warehouse scope and the role the user acts as.
const { engine, version, loadError, loadedAt, loading, refresh, role } = useEngine();
const info = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  return { snap: E.SNAPD() as string, whs: E.WH as string[], whf: E.WHF as string };
});
function setWh(w: string) {
  engine.value!.WHF = w;
  version.value++;
}
const time = (d: Date | null) => (d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
</script>

<template>
  <ErrorBox :error="loadError" />
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <p v-if="info" class="text-ink-2">Stock on <span class="font-medium text-ink">{{ fmtDate(info.snap) }}</span> <span class="text-ink-3">· latest Oracle upload</span></p>
    <p v-else class="text-ink-3">{{ loading ? 'Loading inventory…' : '' }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <label class="sr-only" for="inv-whf">Warehouse</label>
      <select v-if="info" id="inv-whf" class="input h-8 w-auto text-[13px]" :value="info.whf" @change="setWh(($event.target as HTMLSelectElement).value)">
        <option value="">All warehouses</option>
        <option v-for="w in info.whs" :key="w" :value="w">{{ w }}</option>
      </select>
      <label class="sr-only" for="inv-role">Acting as</label>
      <select id="inv-role" class="input h-8 w-auto text-[13px]" :value="role" @change="setRole(($event.target as HTMLSelectElement).value as 'wh' | 'pr')">
        <option value="wh">Warehouse team</option>
        <option value="pr">Procurement</option>
      </select>
      <span class="ml-1 text-[13px] text-ink-3 tabular-nums">Checked {{ time(loadedAt) }}</span>
      <button class="btn btn-quiet btn-sm gap-2" :disabled="loading" @click="refresh()">
        <RefreshCw :size="14" :stroke-width="1.5" :class="loading ? 'animate-spin' : ''" />Refresh
      </button>
      <RouterLink to="/d/inventory/upload" class="btn btn-sm gap-2"><Upload :size="14" :stroke-width="1.5" />Upload files</RouterLink>
    </div>
  </div>
</template>
