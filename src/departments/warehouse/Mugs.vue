<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { api } from '@/api';
import { usePoll, useLoad } from '@/load';
import { fmt, fmtDay, todayLocal } from '@/format';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';
import { CATEGORIES, mugGrid, type Category, type Mug, type MugData } from './types';

const { data, error, reload } = useLoad(() => api<MugData>('/warehouse/mugs'));
usePoll(reload);

const showRemoved = ref(false);
const removedCount = computed(() => (data.value?.mugs ?? []).filter((m) => !m.active).length);
const grid = computed(() => (data.value ? mugGrid(data.value, showRemoved.value) : null));
const today = todayLocal();

// Cells that changed since the last refresh light up for a moment, so live counts are easy to spot.
const flashed = ref(new Set<string>());
let seen: Map<string, number> | null = null;
watch(grid, (g) => {
  if (!g) return;
  const now = new Map<string, number>();
  for (const grp of g.groups) for (const r of grp.rows) for (const w of g.warehouses) now.set(`${r.mug.id}:${w.id}`, r.qty[w.id]);
  if (seen) {
    const changed = new Set([...now].filter(([k, v]) => seen!.has(k) && seen!.get(k) !== v).map(([k]) => k));
    if (changed.size) {
      flashed.value = changed;
      setTimeout(() => (flashed.value = new Set()), 2400);
    }
  }
  seen = now;
});

const busy = ref(false);
const formError = ref<string | null>(null);

// ---------- add / edit a mug ----------
const editing = ref<{ id?: number; name: string; category: Category } | null>(null);
function openMug(category: Category, m?: Mug) {
  formError.value = null;
  editing.value = m ? { id: m.id, name: m.name, category: m.category } : { name: '', category };
}
async function saveMug() {
  busy.value = true;
  formError.value = null;
  try {
    const m = editing.value!;
    if (m.id) await api(`/warehouse/mugs/${m.id}`, { method: 'PATCH', body: { name: m.name, category: m.category } });
    else await api('/warehouse/mugs', { body: { name: m.name, category: m.category } });
    editing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- remove / put back ----------
const removing = ref<{ id: number; name: string; total: number } | null>(null);
async function setActive(id: number, active: boolean) {
  busy.value = true;
  formError.value = null;
  try {
    await api(`/warehouse/mugs/${id}`, { method: 'PATCH', body: { active } });
    removing.value = null;
    reload();
  } catch (e) {
    formError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.flash { animation: flash 2.4s var(--ease-hm); }
@keyframes flash { 0%, 40% { background: var(--color-good-soft); } 100% { background: transparent; } }
@media (prefers-reduced-motion: reduce) { .flash { animation: none; background: var(--color-good-soft); } }
</style>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">Latest count in each warehouse. Updates live as the team counts through the link.</p>
    <label v-if="removedCount" class="flex items-center gap-2 text-[13px] text-ink-2">
      <input v-model="showRemoved" type="checkbox" class="h-4 w-4 accent-ink" />Show removed ({{ removedCount }})
    </label>
  </div>

  <div v-if="grid" class="card overflow-x-auto">
    <table class="table min-w-[960px]">
      <thead>
        <tr>
          <th class="sticky left-0 z-10 w-64 bg-card">Mug</th>
          <th v-for="w in grid.warehouses" :key="w.id" class="text-right">
            {{ w.name.replace(' WH', '') }}
            <span class="block text-xs font-normal" :class="w.last === today ? 'text-ink-3' : 'text-tan-ink'">
              {{ w.last ? (w.last === today ? 'Today' : fmtDay(w.last)) : 'Not counted' }}
            </span>
          </th>
          <th class="text-right">Total</th>
          <th class="w-20" />
        </tr>
      </thead>
      <tbody v-for="g in grid.groups" :key="g.key">
        <tr>
          <td :colspan="grid.warehouses.length + 3" class="bg-raised/60 font-medium">{{ g.label }}</td>
        </tr>
        <tr v-for="r in g.rows" :key="r.mug.id" :class="r.mug.active ? '' : 'text-ink-3'">
          <td class="sticky left-0 z-10 bg-card">
            <span v-if="!r.mug.active">{{ r.mug.name }} <span class="text-[13px]">· removed</span></span>
            <button v-else class="group flex items-center gap-1.5 text-left" @click="openMug(g.key, r.mug)">
              {{ r.mug.name }}<Pencil :size="12" :stroke-width="1.5" class="text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          </td>
          <td
            v-for="w in grid.warehouses"
            :key="w.id"
            class="num"
            :class="[r.qty[w.id] ? '' : 'text-ink-3', flashed.has(`${r.mug.id}:${w.id}`) ? 'flash' : '']"
            :title="r.before[w.id] != null ? `Before: ${fmt(r.before[w.id])}` : undefined"
          >
            {{ r.qty[w.id] ? fmt(r.qty[w.id]) : '–' }}
          </td>
          <td class="num font-medium">{{ fmt(r.total) }}</td>
          <td class="pl-0 text-right">
            <button v-if="!r.mug.active" class="text-[13px] whitespace-nowrap text-good hover:text-ink" :disabled="busy" @click="setActive(r.mug.id, true)">Put back</button>
            <button
              v-else
              class="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-raised hover:text-bad focus-visible:outline-2 focus-visible:outline-good"
              :aria-label="`Remove ${r.mug.name}`"
              :title="`Remove ${r.mug.name}`"
              @click="formError = null; removing = { id: r.mug.id, name: r.mug.name, total: r.total }"
            >
              <Trash2 :size="14" :stroke-width="1.5" />
            </button>
          </td>
        </tr>
        <tr>
          <td class="sticky left-0 z-10 bg-card font-medium">
            {{ g.totalLabel }}
            <button class="ml-3 inline-flex items-center gap-1 text-[13px] font-normal text-ink-2 hover:text-ink" @click="openMug(g.key)">
              <Plus :size="14" :stroke-width="1.5" />Add mug
            </button>
          </td>
          <td v-for="w in grid.warehouses" :key="w.id" class="num font-medium">{{ fmt(g.totals[w.id]) }}</td>
          <td class="num font-semibold">{{ fmt(g.total) }}</td>
          <td />
        </tr>
      </tbody>
      <tbody>
        <tr class="border-t-2 border-ink">
          <td class="sticky left-0 z-10 bg-card font-semibold">Grand total</td>
          <td v-for="w in grid.warehouses" :key="w.id" class="num font-semibold">{{ fmt(grid.grand[w.id]) }}</td>
          <td class="num font-semibold">{{ fmt(grid.grandTotal) }}</td>
          <td />
        </tr>
      </tbody>
    </table>
  </div>

  <Modal v-if="editing" :title="editing.id ? `Edit ${editing.name}` : 'Add mug'" @close="editing = null">
    <form @submit.prevent="saveMug">
      <ErrorBox :error="formError" />
      <div class="field"><label class="label" for="mn">Name</label><input id="mn" v-model="editing.name" class="input" required maxlength="120" /></div>
      <div class="field">
        <label class="label" for="mc">Group</label>
        <select id="mc" v-model="editing.category" class="input">
          <option v-for="c in CATEGORIES" :key="c.key" :value="c.key">{{ c.label }}</option>
        </select>
      </div>
      <p v-if="!editing.id" class="mb-4 text-[13px] text-ink-3">It shows on the count link straight away</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn btn-quiet" @click="editing = null">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </Modal>

  <Modal v-if="removing" :title="`Remove ${removing.name}`" @close="removing = null">
    <ErrorBox :error="formError" />
    <p class="mb-2 text-ink-2">
      {{ removing.name }} will no longer show on the count link, in the totals or in the export.
      Its past counts stay in the history, and you can put it back with Show removed.
    </p>
    <p v-if="removing.total > 0" class="mb-2 font-medium text-bad">The latest counts still have {{ fmt(removing.total) }} pcs of it.</p>
    <div class="mt-5 flex justify-end gap-2">
      <button type="button" class="btn btn-quiet" @click="removing = null">Cancel</button>
      <button class="btn btn-danger" :disabled="busy" @click="setActive(removing.id, false)">{{ busy ? 'Removing…' : 'Remove' }}</button>
    </div>
  </Modal>
</template>
