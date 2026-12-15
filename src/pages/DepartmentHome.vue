<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { api, type AuditEntry, type Department } from '@/api';
import { auth } from '@/auth';
import { useLoad } from '@/load';
import { modules } from '@/departments';
import { exportWorkbook } from '@/excel';
import { activitySheet } from '@/activity';
import { fmtMonth, todayLocal } from '@/format';
import PageHeader from '@/components/PageHeader.vue';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';

const route = useRoute();
const slug = computed(() => String(route.params.slug));
const section = computed(() => String(route.params.section ?? ''));
const { data, error } = useLoad(() => api<{ department: Department }>(`/departments/${slug.value}`), [slug]);
const mod = computed(() => (data.value ? modules[data.value.department.slug] : undefined));

const showExport = ref(false);
const month = ref(todayLocal().slice(0, 7));
const exporting = ref(false);
const exportError = ref<string | null>(null);

async function doExport() {
  const d = data.value!.department;
  exporting.value = true;
  exportError.value = null;
  try {
    const sheets = mod.value ? await mod.value.exportSheets(d, month.value) : [];
    const { entries } = await api<{ entries: AuditEntry[] }>(`/audit?department_id=${d.id}&limit=5000`);
    sheets.push(activitySheet(entries));
    await exportWorkbook(`${d.name} ${fmtMonth(month.value)}`, auth.user!.role === 'admin' ? 'Admin export' : `Exported by ${auth.user!.name}`, sheets);
    showExport.value = false;
  } catch (e) {
    exportError.value = (e as Error).message;
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <ErrorBox :error="error" />
  <template v-if="data">
    <PageHeader :title="data.department.name" :sub="data.department.description">
      <button class="btn btn-quiet" @click="showExport = true"><Download :size="16" :stroke-width="1.5" />Export to Excel</button>
    </PageHeader>

    <nav v-if="mod" class="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
      <RouterLink
        v-for="s in mod.sections"
        :key="s.key"
        :to="`/d/${slug}${s.key ? '/' + s.key : ''}`"
        class="relative flex h-10 shrink-0 items-center px-3 text-sm transition-colors duration-150 ease-hm"
        :class="section === s.key ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink'"
      >
        {{ s.label }}
        <span v-if="section === s.key" class="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-tan" />
      </RouterLink>
    </nav>

    <component :is="mod.Home" v-if="mod" :department="data.department" :section="section" />
    <div v-else class="card px-6 py-12 text-center">
      <h2 class="text-[17px] font-semibold">The {{ data.department.name }} workflow is being set up</h2>
      <p class="mx-auto mt-2 max-w-md text-ink-2">Its screens, dashboard and export are being built from the department's current Excel files. This page becomes the department's workspace once it is ready.</p>
    </div>

    <Modal v-if="showExport" title="Export to Excel" @close="showExport = false">
      <ErrorBox :error="exportError" />
      <div class="field">
        <label class="label" for="em">Month</label>
        <input id="em" v-model="month" class="input" type="month" required />
        <span class="hint">Production for this month, plus current stock, orders, the weekly report and the activity log</span>
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-quiet" @click="showExport = false">Cancel</button>
        <button class="btn" :disabled="exporting || !month" @click="doExport">{{ exporting ? 'Preparing…' : 'Download' }}</button>
      </div>
    </Modal>
  </template>
</template>
