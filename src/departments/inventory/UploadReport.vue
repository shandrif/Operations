<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { Download, Upload } from 'lucide-vue-next';
import { api } from '@/api';
import { todayLocal } from '@/format';
import { alertItems } from './engine/alerts';
import { useEngine } from './engine';
import { en } from './engine/labels';
import { fields } from './engine/run';
import { readWorkbook } from './engine/sheets';

// The files the team uploads (artifact: DAILY and the discontinued list in Settings). Each upload runs the artifact's
// own reader for that report (UPH) and saves what it saves; Clear does what the artifact's Clear did.
const { engine, version } = useEngine();
const stockDate = ref(todayLocal());
const msg = reactive<Record<string, { text: string; bad?: boolean }>>({});
const busy = ref('');

const strip = (h: unknown) => String(h ?? '').replace(/<[^>]*>/g, '');
const files = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return [];
  const daily = (E.DAILY() as any[]).map((f) => ({ k: f.k as string, t: en(f.t), d: en(f.d), src: en(f.src), cols: String(f.cols).replace(/\s*\(.*\)\s*$/, ''), st: strip(f.st()), has: !!f.has() }));
  const disc = Object.keys(E.store.disc || {}).length;
  daily.push({ k: 'disc', t: 'Discontinued items', d: 'A list of item codes the team has stopped, with the reason', src: 'Warehouses', cols: 'Item Code | Reason', st: disc ? `${disc} items` : 'Not uploaded', has: false });
  return daily;
});

async function upload(k: string, e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const E = engine.value!;
  busy.value = k;
  msg[k] = { text: 'Reading…' };
  try {
    const wb = await readWorkbook(file);
    fields['#ohd'] = stockDate.value;
    const r = await E.UPH[k](wb);
    msg[k] = { text: strip(r) };
    // A new On Hand report emails the items near stockout and the high-priority ones to the Warehouse manager.
    if (k === 'oh') {
      const a = await api<{ sent: boolean; items: number }>('/inventory/alerts', { body: { date: stockDate.value, items: alertItems(E) } }).catch(() => null);
      if (a?.sent) msg[k] = { text: `${msg[k].text} · Stock alert emailed (${a.items} items)` };
    }
  } catch (err) {
    msg[k] = { text: `Could not read: ${(err as Error).message || err}`, bad: true };
  } finally {
    busy.value = '';
  }
}

// artifact: the Settings handler for [data-clr]
async function clear(k: string) {
  const E = engine.value!;
  const U = E.store.up;
  busy.value = k;
  try {
    if (k === 'tx') {
      for (const d of Object.keys(U.tx || {})) await E.del('up/tx-' + d);
      U.tx = {};
    } else if (k === 'plan') {
      for (const x of Object.keys(E.store.ntc).filter((x) => E.store.ntc[x].plan)) {
        delete E.store.ntc[x];
        await E.del('ntc/' + x);
      }
    } else if (k === 'sales') {
      for (const m of Object.keys(E.store.sales?.months || {})) await E.del('up/sales-' + m);
      E.store.sales = { months: {} };
      E.SLC = { k: null, v: null };
    } else if (k === 'exp') {
      E.store.exp = null;
      await E.del('up/exp');
    } else if (k === 'sup') {
      E.store.sup = {};
      await E.del('cfg/sup');
    } else if (k === 'expf') {
      E.store.expf = null;
      await E.del('up/expf');
    } else if (k === 'shelf') {
      E.store.shelf = {};
      await E.del('cfg/shelf');
    } else {
      U[k] = null;
      await E.del('up/' + k);
    }
    U.date = E.upDate();
    E.refresh();
    msg[k] = { text: 'Cleared' };
  } catch (err) {
    msg[k] = { text: (err as Error).message, bad: true };
  } finally {
    busy.value = '';
  }
}

// Templates the artifact offered, the same files.
function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
const TEMPLATES: Record<string, () => void> = {
  exp: () =>
    download(
      'expiry_report_template.csv',
      'Inventory Organization,Item,Item Description,Item Primary Unit of Measure,Quantity,Subinventory,Lot,Creation Date,Expiration Date,Item Lot Control\nMain WH,RM01010012,Example item,KG,240,SW10111,L2026-118,2026-06-30,2026-12-31,Full Control\n',
    ),
  shelf: () => {
    const E = engine.value!;
    download('shelf_life_template_food_items.csv', 'Item Code,Item Name,Shelf Life Days\n' + (E.ITEMS as any[]).filter((a) => !E.noExp(a)).map((a) => `${a.i},"${String(a.n || '').replace(/"/g, '""')}",`).join('\n'));
  },
  plan: () =>
    download('delivery_plan_template.csv', 'PO Number,Item Code,Destination WH,Delivery Qty,Delivery Date,Notes\nPO6899,PK01020128,Main WH,500000,2026-11-05,\nPO6899,PK01020128,Main WH,500000,2026-11-20,second shipment\n'),
  disc: () => download('discontinued_items_template.csv', 'Item Code,Reason\nPK01010099,Stopped by the supplier\n'),
};
const snap = computed(() => {
  version.value;
  return engine.value ? String((engine.value as any).DATA?.snap ?? '') : '';
});
</script>

<template>
  <div class="card min-w-0">
    <div class="border-b border-line px-5 py-4">
      <h2 class="text-[17px] font-semibold">Files to upload</h2>
      <p class="mt-1 text-[13px] text-ink-2">
        Upload the Oracle reports in the layout Oracle exports them. Stock, open POs and the delivery plan replace what the app shows; daily movements update issues and the last issue date.
        <template v-if="snap">Movements dated {{ snap }} or earlier are already in the model and are ignored.</template>
      </p>
    </div>
    <ul class="divide-y divide-line">
      <li v-for="f in files" :key="f.k" class="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div class="min-w-0">
          <p class="font-medium">{{ f.t }} <span class="ml-1 text-[13px] font-normal text-ink-3">{{ f.src }}</span></p>
          <p class="text-[13px] text-ink-2">{{ f.d }}</p>
          <p class="code mt-1 break-words whitespace-normal">{{ f.cols }}</p>
          <p class="mt-1 text-[13px] text-ink-3">Last upload: <span :class="f.has ? 'text-ink-2' : ''">{{ f.st }}</span></p>
          <p v-if="msg[f.k]" class="mt-1 text-[13px]" :class="msg[f.k].bad ? 'text-bad' : 'text-good'">{{ msg[f.k].text }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 md:justify-end">
          <template v-if="f.k === 'oh'">
            <label class="sr-only" for="ohd">Stock date</label>
            <input id="ohd" v-model="stockDate" type="date" class="input h-8 w-auto text-[13px]" title="Stock date" />
          </template>
          <label class="btn btn-sm gap-2" :class="busy ? 'pointer-events-none opacity-60' : ''">
            <Upload :size="14" :stroke-width="1.5" />{{ busy === f.k ? 'Working…' : 'Upload' }}
            <input type="file" accept=".xlsx,.csv" class="hidden" :disabled="!!busy" @change="upload(f.k, $event)" />
          </label>
          <button v-if="f.has" class="btn btn-quiet btn-sm" :disabled="!!busy" title="Clear the upload" @click="clear(f.k)">Clear</button>
          <button v-if="TEMPLATES[f.k]" class="btn btn-quiet btn-sm gap-2" @click="TEMPLATES[f.k]()"><Download :size="14" :stroke-width="1.5" />Template</button>
        </div>
      </li>
    </ul>
  </div>
</template>
