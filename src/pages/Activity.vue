<script setup lang="ts">
import { computed, ref } from 'vue';
import { api, fmtDateTime, type AuditEntry, type Department } from '@/api';
import { auth } from '@/auth';
import { useLoad } from '@/load';
import { describe } from '@/activity';
import PageHeader from '@/components/PageHeader.vue';
import ErrorBox from '@/components/ErrorBox.vue';

const isAdmin = computed(() => auth.user?.role === 'admin');
const dept = ref('');
const depts = useLoad(() => (isAdmin.value ? api<{ departments: Department[] }>('/departments') : Promise.resolve(null)));
const { data, error } = useLoad(() => api<{ entries: AuditEntry[] }>(`/audit?limit=300${dept.value ? `&department_id=${dept.value}` : ''}`), [dept]);
</script>

<template>
  <PageHeader title="Activity log" sub="Every sign-in and change, newest first">
    <select v-if="isAdmin" v-model="dept" class="input w-56" aria-label="Filter by department">
      <option value="">All departments</option>
      <option v-for="d in depts.data.value?.departments" :key="d.id" :value="d.id">{{ d.name }}</option>
    </select>
  </PageHeader>
  <ErrorBox :error="error" />
  <div class="card overflow-x-auto">
    <p v-if="!data" class="p-5 text-ink-3">Loading…</p>
    <p v-else-if="!data.entries.length" class="p-5 text-ink-3">No activity yet</p>
    <table v-else class="table">
      <thead>
        <tr><th>When</th><th>Who</th><th v-if="isAdmin">Department</th><th>What</th></tr>
      </thead>
      <tbody>
        <tr v-for="e in data.entries" :key="e.id">
          <td class="whitespace-nowrap text-ink-2 tabular-nums">{{ fmtDateTime(e.at) }}</td>
          <td>{{ e.user_name ?? '—' }}</td>
          <td v-if="isAdmin" class="text-ink-2">{{ e.department_name ?? '—' }}</td>
          <td>{{ describe(e) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
