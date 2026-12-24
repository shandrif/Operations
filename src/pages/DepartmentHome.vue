<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Download } from 'lucide-vue-next';
import { api, type AuditEntry, type Department } from '@/api';
import { auth, canOpen } from '@/auth';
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
const sections = computed(() => mod.value?.sections.filter((s) => canOpen(s.key)) ?? []);

// The ink pill slides under the active tab
const tabs = ref<HTMLElement | null>(null);
const pill = reactive({ x: 0, w: 0 });
watch([section, tabs], () => nextTick(placeTabs));
function placeTabs() {
  const on = tabs.value?.querySelector<HTMLElement>('[data-on]');
  pill.x = on ? on.offsetLeft : 0;
  pill.w = on ? on.offsetWidth : 0;
  // Bring the open tab into view when the strip is wider than the page
  const nav = tabs.value;
  if (nav && on && (on.offsetLeft < nav.scrollLeft || on.offsetLeft + on.offsetWidth > nav.scrollLeft + nav.clientWidth))
    nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2 });
  edges();
}

// When tabs run past the edge, that edge fades out, so it reads as more to scroll to. The wheel scrolls it sideways.
const fade = reactive({ left: false, right: false });
function edges() {
  const nav = tabs.value;
  fade.left = !!nav && nav.scrollLeft > 1;
  fade.right = !!nav && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
}
function wheel(e: WheelEvent) {
  const nav = tabs.value;
  if (!nav || nav.scrollWidth <= nav.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  e.preventDefault();
  nav.scrollLeft += e.deltaY;
}
const tabMask = computed(() => {
  if (!fade.left && !fade.right) return undefined;
  const g = `linear-gradient(to right, ${fade.left ? 'transparent, #000 40px' : '#000'}, ${fade.right ? '#000 calc(100% - 40px), transparent' : '#000'})`;
  return { maskImage: g, WebkitMaskImage: g };
});
window.addEventListener('resize', placeTabs);
onBeforeUnmount(() => window.removeEventListener('resize', placeTabs));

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

<style scoped>
.tab-pill { transition: transform 300ms var(--ease-hm), width 300ms var(--ease-hm), opacity 150ms; }
@media (prefers-reduced-motion: reduce) { .tab-pill { transition: none; } }
</style>

<template>
  <ErrorBox :error="error" />
  <template v-if="data">
    <PageHeader :title="data.department.name" :sub="data.department.description">
      <button v-if="!auth.user?.sections" class="btn btn-quiet" @click="showExport = true"><Download :size="16" :stroke-width="1.5" />Export to Excel</button>
    </PageHeader>

    <nav
      v-if="mod"
      ref="tabs"
      class="no-scrollbar relative mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-card p-1"
      :style="tabMask"
      @scroll.passive="edges"
      @wheel="wheel"
    >
      <span
        class="tab-pill absolute top-1 bottom-1 left-0 rounded-full bg-ink"
        :style="{ transform: `translateX(${pill.x}px)`, width: `${pill.w}px`, opacity: pill.w ? 1 : 0 }"
        aria-hidden="true"
      />
      <RouterLink
        v-for="s in sections"
        :key="s.key"
        :to="`/d/${slug}${s.key ? '/' + s.key : ''}`"
        :data-on="section === s.key || undefined"
        class="relative z-10 flex h-8 shrink-0 items-center rounded-full px-4 text-sm transition-colors duration-200 ease-hm"
        :class="section === s.key ? 'font-medium text-card' : 'text-ink-2 hover:text-ink'"
      >
        <!-- The hidden medium-weight copy reserves the active width, so tabs don't move when the weight changes -->
        <span class="grid"><span class="col-start-1 row-start-1">{{ s.label }}</span><span class="invisible col-start-1 row-start-1 font-medium" aria-hidden="true">{{ s.label }}</span></span>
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
        <span class="hint">{{ mod?.exportHint ?? 'Production for this month, plus current stock, orders, the weekly report and the activity log' }}</span>
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-quiet" @click="showExport = false">Cancel</button>
        <button class="btn" :disabled="exporting || !month" @click="doExport">{{ exporting ? 'Preparing…' : 'Download' }}</button>
      </div>
    </Modal>
  </template>
</template>
