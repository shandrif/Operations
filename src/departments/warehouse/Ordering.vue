<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { addDays, fmtDay, fmtMonth, shiftMonth, todayLocal, weekday } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import { ORDER_TARGET, orderingStatus, type Ordering } from './types';

const month = ref(todayLocal().slice(0, 7));
const lastDay = computed(() => addDays(`${shiftMonth(month.value, 1)}-01`, -1));
const { data, error } = useLoad(
  () => api<{ ordering: Ordering[] }>(`/warehouse/ordering?from=${month.value}-01&to=${lastDay.value}`),
  [month],
);

// One row per day of the month up to today, newest first, like the sheet but easier to fill in.
const rows = computed(() => {
  const saved = new Map((data.value?.ordering ?? []).map((o) => [o.date, o]));
  const out: { date: string; time: string; remarks: string }[] = [];
  for (let d = `${month.value}-01`; d <= lastDay.value && d <= todayLocal(); d = addDays(d, 1)) {
    const o = saved.get(d);
    out.push(reactive({ date: d, time: o?.order_time ?? '', remarks: o?.remarks ?? '' }));
  }
  return out.reverse();
});

const saveError = ref<string | null>(null);
const savedAt = ref<string | null>(null);
async function save(r: { date: string; time: string; remarks: string }) {
  saveError.value = null;
  try {
    await api(`/warehouse/ordering/${r.date}`, { method: 'PUT', body: { order_time: r.time || null, remarks: r.remarks } });
    // No reload: the row already shows what was saved, and a reload would wipe what is typed in other rows.
    savedAt.value = r.date;
  } catch (e) {
    saveError.value = (e as Error).message;
  }
}
</script>

<template>
  <ErrorBox :error="error ?? saveError" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-sm" aria-label="Previous month" @click="month = shiftMonth(month, -1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <p class="min-w-[160px] text-center font-medium">{{ fmtMonth(month) }}</p>
      <button class="btn btn-quiet btn-sm" aria-label="Next month" :disabled="shiftMonth(month, 1) > todayLocal().slice(0, 7)" @click="month = shiftMonth(month, 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <p class="text-ink-2">Delivery is the next day. Target {{ ORDER_TARGET }}. Changes save when you leave a field.</p>
  </div>

  <div class="card overflow-x-auto">
    <table class="table min-w-[760px]">
      <thead>
        <tr><th>Order date</th><th>Delivery date</th><th>Time of order</th><th>Status</th><th>Remarks</th></tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.date">
          <td class="tabular-nums">{{ weekday(r.date) }} {{ fmtDay(r.date) }}</td>
          <td class="tabular-nums text-ink-2">{{ weekday(addDays(r.date, 1)) }} {{ fmtDay(addDays(r.date, 1)) }}</td>
          <td><input v-model="r.time" type="time" class="input h-9 w-32 tabular-nums" :aria-label="`Time of order ${r.date}`" @change="save(r)" /></td>
          <td>
            <span class="badge" :class="orderingStatus(r.time) === 'OK' ? 'badge-good' : 'badge-bad'">{{ orderingStatus(r.time) }}</span>
            <span v-if="savedAt === r.date" class="ml-2 text-xs text-ink-3">Saved</span>
          </td>
          <td><input v-model="r.remarks" class="input h-9" maxlength="500" :aria-label="`Remarks ${r.date}`" @change="save(r)" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
