<script setup lang="ts">
import { ref } from 'vue';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { readReport } from './readReport';
import { fmtStamp, useStock, type Upload } from './stock';

const history = useLoad(() => api<{ uploads: Upload[] }>('/inventory/uploads'));
const stock = useStock();

const date = ref(todayLocal());
const file = ref<File | null>(null);
const input = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const err = ref<string | null>(null);
const done = ref<string | null>(null);

async function upload() {
  if (!file.value) return;
  busy.value = true;
  err.value = null;
  done.value = null;
  try {
    const { columns, rows } = await readReport(file.value);
    const r = await api<{ lines: number; skipped: number }>('/inventory/onhand', { body: { stock_date: date.value, file_name: file.value.name, columns, rows } });
    done.value = `Saved stock on ${fmtDate(date.value)}: ${fmt(r.lines)} item and warehouse lines${r.skipped ? `, ${fmt(r.skipped)} ${r.skipped === 1 ? "row" : "rows"} of other organisations skipped` : ''}`;
    file.value = null;
    if (input.value) input.value.value = '';
    history.reload();
    stock.reload();
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
    <form class="card card-pad self-start" @submit.prevent="upload">
      <h2 class="mb-1 text-[17px] font-semibold">Upload the On Hand report</h2>
      <p class="mb-5 text-[13px] text-ink-2">The Oracle On Hand report as an .xlsx file, all warehouses in one file. It replaces the stock shown in the app.</p>
      <ErrorBox :error="err" />
      <p v-if="done" class="notice">{{ done }}</p>
      <div class="field">
        <label class="label" for="oh-date">Stock date</label>
        <input id="oh-date" v-model="date" class="input" type="date" required />
        <span class="hint">The day the report was taken</span>
      </div>
      <div class="field">
        <label class="label" for="oh-file">Report file</label>
        <input
          id="oh-file"
          ref="input"
          class="input h-auto py-2 text-[13px] file:mr-3 file:rounded-md file:border-0 file:bg-raised file:px-3 file:py-1 file:text-ink"
          type="file"
          accept=".xlsx"
          required
          @change="file = ($event.target as HTMLInputElement).files?.[0] ?? null"
        />
      </div>
      <button class="btn w-full" :disabled="busy || !file">{{ busy ? 'Reading and saving…' : 'Upload' }}</button>
    </form>

    <div class="card min-w-0 self-start">
      <h2 class="border-b border-line px-5 py-4 text-[17px] font-semibold">Recent uploads</h2>
      <ErrorBox :error="history.error.value" />
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr><th>Stock date</th><th>File</th><th class="num">Lines</th><th>Uploaded</th></tr>
          </thead>
          <tbody>
            <tr v-for="u in history.data.value?.uploads ?? []" :key="u.id">
              <td class="whitespace-nowrap font-medium">{{ fmtDate(u.stock_date) }}</td>
              <td class="max-w-[260px] truncate text-ink-2" :title="u.file_name">{{ u.file_name }}</td>
              <td class="num">{{ fmt(u.line_count) }}</td>
              <td class="text-[13px] whitespace-nowrap text-ink-3">{{ fmtStamp(u.uploaded_at) }}{{ u.uploaded_by_name ? ` · ${u.uploaded_by_name}` : '' }}</td>
            </tr>
            <tr v-if="history.data.value && !history.data.value.uploads.length"><td colspan="4" class="py-8 text-center text-ink-3">No uploads yet</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
