<script setup lang="ts">
import { computed, ref } from 'vue';
import { Pencil, Plus, Search } from 'lucide-vue-next';
import { api } from '@/api';
import { useLoad } from '@/load';
import { fmtDate, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { NumberTicker } from '@/components/ui/number-ticker';
import { REGIONS, STATUSES, filterBranches, regionCounts, showPhone, type Branch, type BranchData, type Region, type Status } from './types';

const BASE = '/warehouse/branches';
const { data, error, reload } = useLoad(() => api<BranchData>(BASE));
const branches = computed(() => data.value?.branches ?? []);
const counts = computed(() => regionCounts(branches.value));

// ---------- search and filters ----------
const q = ref('');
const region = ref<Region | ''>('');
const manager = ref('');
const status = ref<Status | ''>('');
const managers = computed(() => [...new Set(branches.value.map((b) => b.area_manager).filter(Boolean))].sort());
const roms = computed(() => {
  const m = new Map<string, { phone: string; email: string }>();
  for (const b of branches.value) if (b.rom_name && !m.has(b.rom_name)) m.set(b.rom_name, { phone: b.rom_phone, email: b.rom_email });
  return m;
});
const shown = computed(() => filterBranches(branches.value, { q: q.value, region: region.value, area_manager: manager.value, status: status.value }));
const filtered = computed(() => !!(q.value || region.value || manager.value || status.value));
const pickRegion = (r: Region) => (region.value = region.value === r ? '' : r);
function clearFilters() {
  q.value = '';
  region.value = '';
  manager.value = '';
  status.value = '';
}

// ---------- add and edit ----------
type Form = {
  id?: number;
  name: string;
  region: Region;
  city: string;
  area_manager: string;
  rom_name: string;
  rom_phone: string;
  rom_email: string;
  status: Status;
  closed_on: string;
  aliases: string;
  note: string;
};
const form = ref<Form | null>(null);
const busy = ref(false);
const formError = ref<string | null>(null);

function open(b?: Branch) {
  formError.value = null;
  form.value = b
    ? {
        id: b.id,
        name: b.name,
        region: b.region,
        city: b.city,
        area_manager: b.area_manager,
        rom_name: b.rom_name,
        rom_phone: showPhone(b.rom_phone),
        rom_email: b.rom_email,
        status: b.status,
        closed_on: b.closed_on ?? '',
        aliases: b.aliases.join(', '),
        note: b.note,
      }
    : { name: '', region: region.value || 'Riyadh', city: '', area_manager: '', rom_name: '', rom_phone: '', rom_email: '', status: 'open', closed_on: '', aliases: '', note: '' };
}
/** Picking a ROM who is already on the list fills in their phone and email. */
function romPicked() {
  const f = form.value!;
  const known = roms.value.get(f.rom_name.trim());
  if (known && !f.rom_phone && !f.rom_email) {
    f.rom_phone = showPhone(known.phone);
    f.rom_email = known.email;
  }
}
function setStatus(s: Status) {
  const f = form.value!;
  f.status = s;
  f.closed_on = s === 'closed' ? f.closed_on || todayLocal() : '';
}
async function save() {
  const { id, ...f } = form.value!;
  busy.value = true;
  formError.value = null;
  try {
    const body = { ...f, closed_on: f.status === 'closed' ? f.closed_on : null };
    await (id ? api(`${BASE}/${id}`, { method: 'PATCH', body }) : api(BASE, { body }));
    await reload();
    form.value = null;
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const editing = computed(() => (form.value?.id ? branches.value.find((b) => b.id === form.value!.id) : undefined));
</script>

<template>
  <ErrorBox :error="error" />

  <template v-if="data">
    <!-- The one rich moment: branches per region and the grand total, as on 'No. of Branches' -->
    <div class="card mb-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
      <button
        v-for="r in counts.rows"
        :key="r.region"
        class="flex flex-col items-start gap-1 border-b border-line px-5 py-4 text-left transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-good lg:border-r lg:border-b-0"
        :class="region === r.region ? 'bg-raised' : ''"
        :aria-pressed="region === r.region"
        @click="pickRegion(r.region)"
      >
        <span class="text-[13px] text-ink-2">{{ r.region }}</span>
        <span class="text-2xl leading-none font-medium tabular-nums">{{ r.open }}</span>
        <span class="text-xs text-ink-3">{{ r.closed ? `${r.closed} closed` : '\u00a0' }}</span>
      </button>
      <div class="flex flex-col items-start gap-1 px-5 py-4">
        <span class="text-[13px] text-ink-2">Grand total</span>
        <span class="text-[30px] leading-none font-medium tabular-nums"><NumberTicker :value="counts.total" :duration="600" /></span>
        <span class="text-xs text-ink-3">open branches</span>
      </div>
    </div>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <label class="relative min-w-[220px] flex-1">
        <span class="sr-only">Search branches</span>
        <Search :size="16" :stroke-width="1.5" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
        <input v-model="q" class="input h-9 pl-9 text-sm" placeholder="Search name, spelling, city, manager" />
      </label>
      <select v-model="region" class="input h-9 w-auto text-sm" aria-label="Region">
        <option value="">All regions</option>
        <option v-for="r in REGIONS" :key="r" :value="r">{{ r }}</option>
      </select>
      <select v-model="manager" class="input h-9 w-auto max-w-[220px] text-sm" aria-label="Area manager">
        <option value="">All area managers</option>
        <option v-for="m in managers" :key="m" :value="m">{{ m }}</option>
      </select>
      <select v-model="status" class="input h-9 w-auto text-sm" aria-label="Status">
        <option value="">Open and closed</option>
        <option v-for="s in STATUSES" :key="s.key" :value="s.key">{{ s.label }}</option>
      </select>
      <button class="btn btn-quiet btn-sm h-9" @click="open()"><Plus :size="16" :stroke-width="1.5" />Add branch</button>
    </div>
    <p class="mb-3 text-[13px] text-ink-2">
      Showing <span class="tabular-nums">{{ shown.length }}</span> of <span class="tabular-nums">{{ branches.length }}</span> branches
      <button v-if="filtered" class="ml-2 underline underline-offset-2 hover:text-ink" @click="clearFilters">Clear filters</button>
    </p>

    <div class="card overflow-x-auto">
      <table class="table min-w-[980px]">
        <thead>
          <tr>
            <th>Branch</th>
            <th>Region</th>
            <th>City</th>
            <th>Area manager</th>
            <th>ROM</th>
            <th>Status</th>
            <th class="w-12" />
          </tr>
        </thead>
        <tbody>
          <tr v-if="!shown.length">
            <td colspan="7" class="py-6 text-center text-ink-3">{{ branches.length ? 'No branches match these filters' : 'No branches yet' }}</td>
          </tr>
          <tr v-for="b in shown" :key="b.id" :class="b.status === 'closed' ? 'text-ink-3' : ''">
            <td class="max-w-[300px] py-2">
              <p class="font-medium" :class="b.status === 'closed' ? 'text-ink-2' : ''">{{ b.name }}</p>
              <p v-if="b.aliases.length" class="text-xs text-ink-3">Also {{ b.aliases.join(', ') }}</p>
              <p v-if="b.note" class="text-xs text-ink-3">{{ b.note }}</p>
            </td>
            <td>{{ b.region }}</td>
            <td>{{ b.city }}</td>
            <td class="text-[13px]">{{ b.area_manager }}</td>
            <td class="py-2 text-[13px]">
              <p>{{ b.rom_name }}</p>
              <p class="text-xs text-ink-3">
                <a v-if="b.rom_phone" :href="`tel:${b.rom_phone}`" class="tabular-nums hover:text-ink hover:underline">{{ showPhone(b.rom_phone) }}</a>
                <template v-if="b.rom_phone && b.rom_email"> · </template>
                <a v-if="b.rom_email" :href="`mailto:${b.rom_email}`" class="hover:text-ink hover:underline">{{ b.rom_email }}</a>
              </p>
            </td>
            <td>
              <span v-if="b.status === 'closed'" class="badge badge-bad">Closed{{ b.closed_on ? ` ${fmtDate(b.closed_on)}` : '' }}</span>
              <span v-else class="badge badge-good">Open</span>
            </td>
            <td class="pl-0 text-right">
              <button
                class="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-good"
                :aria-label="`Edit ${b.name}`"
                :title="`Edit ${b.name}`"
                @click="open(b)"
              >
                <Pencil :size="14" :stroke-width="1.5" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>

  <Modal v-if="form" :title="form.id ? `Edit ${editing?.name ?? 'branch'}` : 'Add branch'" wide @close="form = null">
    <form @submit.prevent="save">
      <ErrorBox :error="formError" />
      <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
        <label class="field sm:col-span-2"><span class="label">Branch name</span><input v-model="form.name" class="input" maxlength="120" required /></label>
        <label class="field">
          <span class="label">Region</span>
          <select v-model="form.region" class="input"><option v-for="r in REGIONS" :key="r" :value="r">{{ r }}</option></select>
        </label>
        <label class="field"><span class="label">City</span><input v-model="form.city" class="input" maxlength="80" /></label>
        <label class="field sm:col-span-2">
          <span class="label">Area manager</span>
          <input v-model="form.area_manager" class="input" maxlength="120" list="branch-managers" />
        </label>
        <label class="field">
          <span class="label">ROM</span>
          <input v-model="form.rom_name" class="input" maxlength="120" list="branch-roms" @change="romPicked" />
        </label>
        <label class="field"><span class="label">ROM phone</span><input v-model="form.rom_phone" class="input tabular-nums" inputmode="tel" maxlength="40" /></label>
        <label class="field"><span class="label">ROM email</span><input v-model="form.rom_email" class="input" type="email" maxlength="254" /></label>
      </div>
      <label class="field">
        <span class="label">Other spellings</span>
        <input v-model="form.aliases" class="input" maxlength="2000" />
        <span class="hint">Separate with commas. Used to find the branch and to match names in imported files.</span>
      </label>
      <label class="field"><span class="label">Note</span><input v-model="form.note" class="input" maxlength="500" /></label>
      <div v-if="form.id" class="mb-5 flex flex-wrap items-end gap-4 rounded-lg bg-raised/60 px-4 py-3">
        <div>
          <span class="label">Status</span>
          <div class="mt-1.5 flex gap-1">
            <button
              v-for="s in STATUSES"
              :key="s.key"
              type="button"
              class="btn btn-sm"
              :class="form.status === s.key ? '' : 'btn-quiet'"
              :aria-pressed="form.status === s.key"
              @click="setStatus(s.key)"
            >
              {{ s.label }}
            </button>
          </div>
        </div>
        <label v-if="form.status === 'closed'" class="flex flex-col gap-1.5">
          <span class="label">Closed on</span>
          <input v-model="form.closed_on" class="input h-8 text-sm" type="date" />
        </label>
        <p class="hint basis-full">A closed branch stays on the list and drops out of the open count.</p>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="form = null">Cancel</button>
        <button class="btn btn-accent" :disabled="busy">Save</button>
      </div>
    </form>
    <datalist id="branch-managers"><option v-for="m in managers" :key="m" :value="m" /></datalist>
    <datalist id="branch-roms"><option v-for="[name] in roms" :key="name" :value="name" /></datalist>
  </Modal>
</template>
