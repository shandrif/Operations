<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmt, fmtDate, fmtMonth, shiftMonth, todayLocal, weekday } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import StatCard from '@/components/StatCard.vue';
import { shortName, tons, type Product, type Production } from './types';

const month = ref(todayLocal().slice(0, 7));
const products = useLoad(() => api<{ products: Product[] }>('/roastery/products'));
const prod = useLoad(() => api<Production>(`/roastery/production?month=${month.value}`), [month]);

const qty = computed(() => {
  const m = new Map<string, number>();
  for (const e of prod.data.value?.entries ?? []) m.set(`${e.product_id}|${e.date}`, e.quantity);
  return m;
});
const dayOff = computed(() => new Set((prod.data.value?.day_info ?? []).filter((d) => d.day_off).map((d) => d.date)));
const days = computed(() => prod.data.value?.days ?? []);

// Rows: active products, plus inactive ones that have output this month.
const rows = computed(() => {
  const used = new Set((prod.data.value?.entries ?? []).map((e) => e.product_id));
  return (products.data.value?.products ?? [])
    .filter((p) => p.active || used.has(p.id))
    .map((p) => {
      const total = days.value.reduce((s, d) => s + (qty.value.get(`${p.id}|${d}`) ?? 0), 0);
      return { ...p, total };
    });
});
const byId = computed(() => new Map((products.data.value?.products ?? []).map((p) => [p.id, p])));
const dayTons = (d: string) =>
  (prod.data.value?.entries ?? []).filter((e) => e.date === d).reduce((s, e) => s + tons(e.quantity, byId.value.get(e.product_id)?.kg_per_unit ?? null), 0);
const monthTons = computed(() => days.value.reduce((s, d) => s + dayTons(d), 0));
const bags = computed(() => rows.value.filter((r) => r.kg_per_unit === 0.25).reduce((s, r) => s + r.total, 0));
const daysWorked = computed(() => days.value.filter((d) => dayTons(d) > 0).length);
const today = todayLocal();

// ---------- entry form ----------
const editing = ref(false);
const form = ref({ date: today, day_off: false, note: '', values: {} as Record<number, string> });
const formError = ref<string | null>(null);
const busy = ref(false);

async function openDay(date: string) {
  formError.value = null;
  const m = date.slice(0, 7);
  const data = m === month.value ? prod.data.value : await api<Production>(`/roastery/production?month=${m}`);
  const values: Record<number, string> = {};
  for (const e of data?.entries ?? []) if (e.date === date) values[e.product_id] = String(e.quantity);
  const info = data?.day_info.find((d) => d.date === date);
  form.value = { date, day_off: !!info?.day_off, note: info?.note ?? '', values };
  editing.value = true;
}
async function changeDate(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  if (v) await openDay(v);
}

async function save() {
  busy.value = true;
  formError.value = null;
  try {
    const entries = Object.entries(form.value.values)
      .filter(([, v]) => v !== '' && v != null)
      .map(([id, v]) => ({ product_id: Number(id), quantity: Number(v) }));
    await api(`/roastery/production/${form.value.date}`, { method: 'PUT', body: { entries, day_off: form.value.day_off, note: form.value.note } });
    editing.value = false;
    month.value = form.value.date.slice(0, 7);
    prod.reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const formProducts = computed(() => (products.data.value?.products ?? []).filter((p) => p.active || form.value.values[p.id]));
</script>

<template>
  <ErrorBox :error="products.error.value ?? prod.error.value" />

  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-2">
      <button class="btn btn-quiet btn-icon" aria-label="Previous month" @click="month = shiftMonth(month, -1)"><ChevronLeft :size="16" :stroke-width="1.5" /></button>
      <h2 class="w-40 text-center text-[17px] font-semibold">{{ fmtMonth(month) }}</h2>
      <button class="btn btn-quiet btn-icon" aria-label="Next month" @click="month = shiftMonth(month, 1)"><ChevronRight :size="16" :stroke-width="1.5" /></button>
    </div>
    <button class="btn" @click="openDay(today)"><Plus :size="16" :stroke-width="1.5" />Enter production</button>
  </div>

  <div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
    <StatCard label="Roasted" :value="monthTons" :decimals="1" unit="t" detail="1 kg products and 250 g bags" />
    <StatCard label="250 g bags" :value="bags" unit="pcs" detail="All 250 g products" />
    <StatCard label="Production days" :value="daysWorked" :detail="`${dayOff.size} ${dayOff.size === 1 ? 'day' : 'days'} off`" />
  </div>

  <div class="card overflow-x-auto">
    <table class="table text-[13px]">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 min-w-[240px] bg-card">Product</th>
          <th class="num">Total</th>
          <th
            v-for="d in days"
            :key="d"
            class="num cursor-pointer px-2 hover:text-ink"
            :class="[dayOff.has(d) ? 'bg-raised' : '', d === today ? 'text-tan-ink' : '']"
            :title="`Enter ${fmtDate(d)}`"
            @click="openDay(d)"
          >
            <span class="block text-[11px] font-normal text-ink-3">{{ weekday(d).slice(0, 2) }}</span>{{ Number(d.slice(8)) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.id">
          <td class="sticky left-0 z-10 bg-card">
            <p class="truncate" :class="r.active ? '' : 'text-ink-3'">{{ shortName(r.name) }}</p>
            <p class="code">{{ r.code }}</p>
          </td>
          <td class="num font-medium whitespace-nowrap">{{ r.total ? fmt(r.total) : '' }} <span v-if="r.total" class="text-ink-3">{{ r.unit }}</span></td>
          <td v-for="d in days" :key="d" class="num cursor-pointer px-2 hover:bg-raised" :class="dayOff.has(d) ? 'bg-raised text-ink-3' : ''" @click="openDay(d)">
            {{ qty.get(`${r.id}|${d}`) ? fmt(qty.get(`${r.id}|${d}`)) : '' }}
          </td>
        </tr>
      </tbody>
      <tfoot>
        <tr class="font-medium">
          <td class="sticky left-0 z-10 border-t border-line-strong bg-card">Roasted, tons</td>
          <td class="num border-t border-line-strong whitespace-nowrap">{{ fmt(monthTons, 1) }} t</td>
          <td v-for="d in days" :key="d" class="num border-t border-line-strong px-2" :class="dayOff.has(d) ? 'bg-raised text-ink-3' : ''">
            {{ dayOff.has(d) && !dayTons(d) ? 'Off' : dayTons(d) ? fmt(dayTons(d), 1) : '' }}
          </td>
        </tr>
      </tfoot>
    </table>
  </div>
  <p class="mt-3 text-[13px] text-ink-3">1 kg products in kg, bags in pieces. Tons count 1 kg products and 250 g bags, as in the daily roasting report. Click a day to change it.</p>

  <Modal v-if="editing" :title="`Production for ${fmtDate(form.date)}`" wide @close="editing = false">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="mb-5 grid gap-4 sm:grid-cols-[200px_1fr]">
        <div class="field mb-0"><label class="label" for="pd">Date</label><input id="pd" :value="form.date" class="input" type="date" required @change="changeDate" /></div>
        <div class="field mb-0"><label class="label" for="pn">Note</label><input id="pn" v-model="form.note" class="input" maxlength="500" placeholder="Optional" /></div>
      </div>
      <label class="mb-5 flex items-center gap-2 text-sm"><input v-model="form.day_off" type="checkbox" class="h-4 w-4 accent-ink" />Day off</label>
      <div class="divide-y divide-line rounded-lg border border-line">
        <div v-for="p in formProducts" :key="p.id" class="flex items-center gap-3 px-3 py-2">
          <label :for="`q${p.id}`" class="min-w-0 flex-1">
            <span class="block truncate text-sm">{{ shortName(p.name) }}</span>
            <span class="code">{{ p.code }}</span>
          </label>
          <input :id="`q${p.id}`" v-model="form.values[p.id]" class="input h-9 w-32 text-right tabular-nums" type="number" min="0" step="any" inputmode="decimal" />
          <span class="w-8 text-[13px] text-ink-3">{{ p.unit }}</span>
        </div>
      </div>
      <div class="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-card px-5 py-4">
        <button type="button" class="btn btn-quiet" @click="editing = false">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save day' }}</button>
      </div>
    </form>
  </Modal>
</template>
