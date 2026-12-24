<script setup lang="ts">
import { ref } from 'vue';
import { api, parseUtc, type AuditEntry, type Department, type User } from '@/api';
import { useLoad } from '@/load';
import { modules } from '@/departments';
import { exportWorkbook, type ExportSheet } from '@/excel';
import { activitySheet } from '@/activity';
import { addDays, fmtDay, fmtMonth, todayLocal, weekLabel } from '@/format';
import { buildWeeklySummary } from '@/weekly-report';
import PageHeader from '@/components/PageHeader.vue';
import ErrorBox from '@/components/ErrorBox.vue';

const { data, error } = useLoad(() => api<{ departments: Department[] }>('/departments'));
const month = ref(todayLocal().slice(0, 7));
const busy = ref<string | null>(null);
const err = ref<string | null>(null);

async function run(key: string, fn: () => Promise<void>) {
  busy.value = key;
  err.value = null;
  try {
    await fn();
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = null;
  }
}

const departmentsSheet = (depts: Department[]): ExportSheet<Department> => ({
  name: 'Departments',
  rows: depts,
  columns: [
    { header: 'Department', value: (d) => d.name, width: 24 },
    { header: 'Description', value: (d) => d.description, width: 44 },
    { header: 'Manager', value: (d) => d.manager_name ?? '', width: 24 },
    { header: 'Manager email', value: (d) => d.manager_email ?? '', width: 30 },
    { header: 'Status', value: (d) => (d.active ? 'Active' : 'Inactive'), width: 12 },
    { header: 'Workflow', value: (d) => (modules[d.slug] ? 'Live' : 'Setting up'), width: 14 },
  ],
});
const usersSheet = (users: User[]): ExportSheet<User> => ({
  name: 'Users',
  rows: users,
  columns: [
    { header: 'Name', value: (u) => u.name, width: 24 },
    { header: 'Email', value: (u) => u.email, width: 30 },
    { header: 'Role', value: (u) => (u.role === 'admin' ? 'Admin' : u.sections ? 'Staff' : 'Manager'), width: 12 },
    { header: 'Department', value: (u) => u.department_name ?? 'All', width: 20 },
    { header: 'Status', value: (u) => (u.active ? 'Active' : 'Inactive'), width: 12 },
    { header: 'Last sign-in', value: (u) => parseUtc(u.last_login_at), format: 'dd-mmm-yyyy hh:mm', width: 20 },
  ],
});

const fullExport = () =>
  run('all', async () => {
    const depts = data.value!.departments;
    const [{ users }, { entries }] = await Promise.all([api<{ users: User[] }>('/users'), api<{ entries: AuditEntry[] }>('/audit?limit=5000')]);
    const sheets: ExportSheet[] = [departmentsSheet(depts), usersSheet(users)];
    for (const d of depts) if (modules[d.slug]) sheets.push(...(await modules[d.slug].exportSheets(d, month.value)));
    sheets.push(activitySheet(entries));
    await exportWorkbook(`Operations ${fmtMonth(month.value)}`, 'Full export, all departments', sheets);
  });

// The weekly report: the leadership summary, then each live department's detail for that week.
const lastSunday = addDays(todayLocal(), -new Date(`${todayLocal()}T00:00:00Z`).getUTCDay());
const weekOptions = Array.from({ length: 12 }, (_, i) => addDays(lastSunday, -7 * i));
const week = ref(weekOptions[1]);
const weekTitleOf = (w: string) => `${weekLabel(w, true)} (${fmtDay(w)} - ${fmtDay(addDays(w, 6))})`;
const weeklyExport = () =>
  run('week', async () => {
    const depts = data.value!.departments.filter((d) => d.active && modules[d.slug]);
    const has = (slug: string) => depts.some((d) => d.slug === slug);
    const wh = has('inventory') ? await import('@/departments/inventory/export') : null;
    const roast = has('roastery') ? await import('@/departments/roastery/export') : null;
    const warehouse = wh ? await wh.warehouseWeekly() : null;
    const sheets: ExportSheet[] = [await buildWeeklySummary(week.value, todayLocal(), warehouse)];
    if (roast) sheets.push(...(await roast.roasteryWeekSheets(week.value)));
    if (wh) sheets.push(...(await wh.inventorySheets()));
    await exportWorkbook(`Weekly report ${weekTitleOf(week.value)}`, 'All departments', sheets);
  });

const deptExport = (d: Department) =>
  run(`d${d.id}`, async () => {
    const sheets = modules[d.slug] ? await modules[d.slug].exportSheets(d, month.value) : [];
    const { entries } = await api<{ entries: AuditEntry[] }>(`/audit?department_id=${d.id}&limit=5000`);
    sheets.push(activitySheet(entries));
    await exportWorkbook(`${d.name} ${fmtMonth(month.value)}`, 'Admin export', sheets);
  });
</script>

<template>
  <PageHeader title="Exports" sub="HM-branded Excel workbooks with every department's data">
    <label class="flex items-center gap-2 text-sm text-ink-2">Month<input v-model="month" class="input w-44" type="month" /></label>
  </PageHeader>
  <ErrorBox :error="error ?? err" />

  <div class="card card-pad mb-4 flex flex-wrap items-center justify-between gap-4">
    <div>
      <h2 class="text-[17px] font-semibold">Weekly report</h2>
      <p class="text-sm text-ink-2">One workbook for leadership: a summary of the week across Roastery and Warehouse, then each department's detail</p>
    </div>
    <div class="flex items-center gap-2">
      <select v-model="week" class="input w-64" aria-label="Week">
        <option v-for="w in weekOptions" :key="w" :value="w">{{ weekTitleOf(w) }}{{ w === lastSunday ? ', so far' : '' }}</option>
      </select>
      <button class="btn btn-accent" :disabled="!data || !!busy" @click="weeklyExport">{{ busy === 'week' ? 'Preparing…' : 'Export week' }}</button>
    </div>
  </div>

  <div class="card card-pad mb-4 flex flex-wrap items-center justify-between gap-4">
    <div>
      <h2 class="text-[17px] font-semibold">Full export</h2>
      <p class="text-sm text-ink-2">One workbook: departments, users, every live department's data for {{ fmtMonth(month) }}, and the activity log</p>
    </div>
    <button class="btn" :disabled="!data || !!busy || !month" @click="fullExport">{{ busy === 'all' ? 'Preparing…' : 'Export everything' }}</button>
  </div>

  <div class="card">
    <h2 class="px-5 pt-5 pb-2 text-[17px] font-semibold">By department</h2>
    <div v-for="d in data?.departments" :key="d.id" class="flex items-center justify-between gap-4 border-t border-line px-5 py-3">
      <div>
        <p class="font-medium">{{ d.name }}</p>
        <p class="text-[13px] text-ink-3">{{ modules[d.slug] ? 'Department data and activity' : 'Activity only, until the workflow is live' }}</p>
      </div>
      <button class="btn btn-quiet btn-sm" :disabled="!!busy || !month" @click="deptExport(d)">{{ busy === `d${d.id}` ? 'Preparing…' : 'Export' }}</button>
    </div>
  </div>
</template>
