<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api, fmtDateTime, type AuditEntry, type Department } from '@/api';
import { useLoad } from '@/load';
import { modules } from '@/departments';
import { describeAfterName } from '@/activity';
import PageHeader from '@/components/PageHeader.vue';
import StatCard from '@/components/StatCard.vue';
import ErrorBox from '@/components/ErrorBox.vue';

interface OverviewData {
  departments: { n: number; active: number };
  users: { n: number; active: number; managers: number };
  activity: { id: number; actions_7d: number; last_activity: string | null }[];
}
const o = useLoad(() => api<OverviewData>('/overview'));
const d = useLoad(() => api<{ departments: Department[] }>('/departments'));
const a = useLoad(() => api<{ entries: AuditEntry[] }>('/audit?limit=8'));
const activity = computed(() => new Map(o.data.value?.activity.map((x) => [x.id, x])));
const weekActions = computed(() => o.data.value?.activity.reduce((s, x) => s + x.actions_7d, 0) ?? null);
const live = computed(() => d.data.value?.departments.filter((x) => modules[x.slug]).length ?? null);
</script>

<template>
  <PageHeader title="Overview" sub="Every department in one place" />
  <ErrorBox :error="o.error.value ?? d.error.value ?? a.error.value" />

  <div class="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
    <StatCard label="Departments" :value="o.data.value?.departments.active ?? null" detail="Active" />
    <StatCard label="Managers" :value="o.data.value?.users.managers ?? null" detail="One per department" />
    <StatCard label="Working in the app" :value="live" detail="Departments with a live workflow" />
    <StatCard label="Changes this week" :value="weekActions" detail="Across all departments" />
  </div>

  <div class="grid gap-8 lg:grid-cols-[3fr_2fr]">
    <section>
      <div class="mb-3 flex h-8 items-center justify-between">
        <h2 class="text-[17px] font-semibold">Departments</h2>
        <RouterLink to="/departments" class="btn btn-quiet btn-sm">Manage</RouterLink>
      </div>
      <div class="flex flex-col gap-3">
        <RouterLink
          v-for="dep in d.data.value?.departments"
          :key="dep.id"
          :to="`/d/${dep.slug}`"
          class="card card-pad block transition-colors duration-150 ease-hm hover:border-line-strong"
        >
          <div class="flex items-center justify-between gap-3">
            <h3 class="text-[17px] font-semibold">{{ dep.name }}</h3>
            <span v-if="!dep.active" class="badge">Inactive</span>
            <span v-else-if="modules[dep.slug]" class="badge badge-good">Live</span>
            <span v-else class="badge badge-tan">Setting up</span>
          </div>
          <p class="mt-1 text-[13px] text-ink-2">
            Manager: {{ dep.manager_name ?? 'not assigned' }} · {{ activity.get(dep.id)?.actions_7d ?? 0 }}
            {{ activity.get(dep.id)?.actions_7d === 1 ? 'change' : 'changes' }} this week
          </p>
        </RouterLink>
      </div>
    </section>

    <section>
      <div class="mb-3 flex h-8 items-center justify-between">
        <h2 class="text-[17px] font-semibold">Recent activity</h2>
        <RouterLink to="/activity" class="btn btn-quiet btn-sm">View all</RouterLink>
      </div>
      <div class="card divide-y divide-line">
        <p v-if="a.data.value?.entries.length === 0" class="p-5 text-ink-3">No activity yet</p>
        <div v-for="e in a.data.value?.entries" :key="e.id" class="px-5 py-3 text-sm">
          <span class="font-medium">{{ e.user_name ?? '—' }}</span> {{ describeAfterName(e) }}
          <span v-if="e.department_name" class="text-ink-3"> · {{ e.department_name }}</span>
          <p class="text-[13px] text-ink-3">{{ fmtDateTime(e.at) }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
