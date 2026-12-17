<script setup lang="ts">
// Factory update: the free-form weekly report (the right-hand side of the Roasting Factory slide).
// Every heading and point is the factory's own text, so any kind of update fits.
import { computed, nextTick, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, CircleCheck, IndentDecrease, IndentIncrease, Pencil, Plus, Trash2, X } from 'lucide-vue-next';
import { api, fmtDateTime } from '@/api';
import { useLoad } from '@/load';
import { fmtDate, todayLocal } from '@/format';
import { defaultTitle, type Point, type PointStatus, type Section } from '../../../worker/factory-update';
import ErrorBox from '@/components/ErrorBox.vue';
import Modal from '@/components/Modal.vue';

interface Update { id: number; date: string; title: string; sections: Section[]; updated_at: string; updated_by_name: string | null }

const { data, error, reload } = useLoad(() => api<{ updates: Update[] }>('/roastery/updates'));
const updates = computed(() => data.value?.updates ?? []);
const selectedId = ref<number | null>(null);
const selected = computed(() => updates.value.find((u) => u.id === selectedId.value) ?? updates.value[0] ?? null);
watch(updates, (list) => {
  if (selectedId.value && !list.some((u) => u.id === selectedId.value)) selectedId.value = null;
});

const titleOf = (u: { title: string; date: string }) => u.title || defaultTitle(u.date);

// ---------- editing ----------
interface Draft { id: number; date: string; title: string; sections: Section[]; updated_at: string | null }
const draft = ref<Draft | null>(null);
const original = ref('');
const busy = ref(false);
const saveError = ref<string | null>(null);
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function startNew() {
  const today = todayLocal();
  const existing = updates.value.find((u) => u.date === today);
  if (existing) return edit(existing);
  // A new update starts from the latest one, so points that carry over don't have to be typed again.
  const last = updates.value[0];
  draft.value = {
    id: 0,
    date: today,
    title: defaultTitle(today),
    updated_at: null,
    sections: last ? copy(last.sections) : [{ title: 'Coffee beans', items: [] }, { title: 'Machines: maintenance and services', items: [] }],
  };
  original.value = '';
  saveError.value = null;
}
function edit(u: Update) {
  selectedId.value = u.id;
  draft.value = { id: u.id, date: u.date, title: titleOf(u), sections: copy(u.sections), updated_at: u.updated_at };
  original.value = JSON.stringify(draft.value);
  saveError.value = null;
}
// A title still reading the automatic week label follows the date when the date changes.
watch(
  () => draft.value?.date,
  (now, before) => {
    const d = draft.value;
    if (d && now && before && d.title === defaultTitle(before)) d.title = defaultTitle(now);
  },
);
function cancel() {
  if (draft.value && JSON.stringify(draft.value) !== original.value && !confirm('Discard the changes to this update?')) return;
  draft.value = null;
}
async function save() {
  const d = draft.value!;
  busy.value = true;
  saveError.value = null;
  try {
    const body = { date: d.date, title: d.title, sections: d.sections, updated_at: d.updated_at };
    if (d.id) await api(`/roastery/updates/${d.id}`, { method: 'PATCH', body });
    else selectedId.value = (await api<{ id: number }>('/roastery/updates', { body })).id;
    draft.value = null;
    await reload();
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const deleting = ref<Update | null>(null);
async function remove() {
  busy.value = true;
  try {
    await api(`/roastery/updates/${deleting.value!.id}`, { method: 'DELETE' });
    deleting.value = null;
    selectedId.value = null;
    await reload();
  } catch (e) {
    saveError.value = (e as Error).message;
    deleting.value = null;
  } finally {
    busy.value = false;
  }
}

// ---------- editor actions ----------
const move = <T,>(list: T[], i: number, by: number) => {
  const j = i + by;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
};
const blankPoint = (level: 0 | 1 = 0): Point => ({ text: '', level, status: '' });
async function addPoint(s: Section, after = s.items.length - 1, level: 0 | 1 = 0) {
  s.items.splice(after + 1, 0, blankPoint(level));
  await nextTick();
  focusPoint(s, after + 1);
}
function focusPoint(s: Section, i: number) {
  const si = draft.value!.sections.indexOf(s);
  document.querySelector<HTMLTextAreaElement>(`[data-point="${si}-${i}"]`)?.focus();
}
async function addSection() {
  draft.value!.sections.push({ title: '', items: [blankPoint()] });
  await nextTick();
  document.querySelector<HTMLInputElement>(`[data-section="${draft.value!.sections.length - 1}"]`)?.focus();
}
function removeSection(i: number) {
  const s = draft.value!.sections[i];
  if (s.items.some((p) => p.text.trim()) && !confirm(`Remove the heading "${s.title || 'Untitled'}" and its points?`)) return;
  draft.value!.sections.splice(i, 1);
}
const STATUSES: { value: PointStatus; label: string }[] = [
  { value: '', label: 'No status' },
  { value: 'pending', label: 'Pending' },
  { value: 'done', label: 'Done' },
];
</script>

<template>
  <ErrorBox :error="error" />
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-ink-2">The weekly factory report: beans, machines, projects, anything worth sharing</p>
    <button v-if="!draft" class="btn" @click="startNew"><Plus :size="16" :stroke-width="1.5" />New update</button>
  </div>

  <div v-if="data" class="grid gap-4 lg:grid-cols-[240px_1fr]">
    <!-- Past updates -->
    <nav class="card h-fit overflow-hidden" aria-label="Factory updates">
      <p v-if="!updates.length" class="p-4 text-[13px] text-ink-3">No updates yet</p>
      <button
        v-for="u in updates"
        :key="u.id"
        type="button"
        class="flex w-full flex-col items-start border-b border-line px-4 py-3 text-left transition-colors last:border-b-0"
        :class="selected?.id === u.id && !(draft && !draft.id) ? 'bg-raised' : 'hover:bg-raised/60'"
        :disabled="!!draft"
        @click="selectedId = u.id"
      >
        <span class="font-medium">{{ titleOf(u) }}</span>
        <span class="text-[13px] text-ink-3">{{ fmtDate(u.date) }}</span>
      </button>
    </nav>

    <!-- Editor -->
    <form v-if="draft" class="card card-pad" @submit.prevent="save">
      <ErrorBox :error="saveError" />
      <div class="mb-5 grid gap-3 sm:grid-cols-[180px_1fr]">
        <div class="field mb-0"><label class="label" for="fu-date">Date</label><input id="fu-date" v-model="draft.date" type="date" class="input" required /></div>
        <div class="field mb-0"><label class="label" for="fu-title">Title</label><input id="fu-title" v-model="draft.title" class="input" maxlength="150" placeholder="Week 50" /></div>
      </div>

      <section v-for="(s, si) in draft.sections" :key="si" class="mb-4 rounded-xl border border-line p-3 sm:p-4">
        <div class="mb-3 flex items-center gap-2">
          <input v-model="s.title" :data-section="si" class="input min-w-0 flex-1 font-semibold" maxlength="150" placeholder="Heading, for example Coffee beans" :aria-label="`Heading ${si + 1}`" />
          <button type="button" class="btn btn-quiet btn-sm" :disabled="si === 0" aria-label="Move heading up" @click="move(draft.sections, si, -1)"><ArrowUp :size="16" :stroke-width="1.5" /></button>
          <button type="button" class="btn btn-quiet btn-sm" :disabled="si === draft.sections.length - 1" aria-label="Move heading down" @click="move(draft.sections, si, 1)"><ArrowDown :size="16" :stroke-width="1.5" /></button>
          <button type="button" class="btn btn-quiet btn-sm" aria-label="Remove heading" @click="removeSection(si)"><Trash2 :size="16" :stroke-width="1.5" /></button>
        </div>

        <div v-for="(p, pi) in s.items" :key="pi" class="mb-3 flex flex-wrap items-start gap-2 sm:mb-2 sm:flex-nowrap" :class="p.level ? 'pl-6 sm:pl-8' : ''">
          <span class="mt-3.5 h-1.5 w-1.5 shrink-0 rounded-full" :class="p.level ? 'border border-ink-3' : 'bg-ink-2'" aria-hidden="true" />
          <textarea
            v-model="p.text"
            :data-point="`${si}-${pi}`"
            rows="1"
            class="input min-h-10 min-w-0 flex-1 basis-[calc(100%-1rem)] resize-none py-2 [field-sizing:content] sm:basis-0"
            maxlength="1000"
            placeholder="Write the point"
            :aria-label="`Point ${pi + 1} under ${s.title || 'heading ' + (si + 1)}`"
            @keydown.enter.exact.prevent="addPoint(s, pi, p.level)"
          />
          <div class="ml-3.5 flex shrink-0 items-start gap-2 sm:ml-0 sm:contents">
          <select v-model="p.status" class="input w-32 shrink-0" :aria-label="`Status of point ${pi + 1}`">
            <option v-for="o in STATUSES" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <button type="button" class="btn btn-quiet btn-sm mt-1" :aria-label="p.level ? 'Make it a main point' : 'Make it a sub-point'" :title="p.level ? 'Main point' : 'Sub-point'" @click="p.level = p.level ? 0 : 1">
            <IndentDecrease v-if="p.level" :size="16" :stroke-width="1.5" /><IndentIncrease v-else :size="16" :stroke-width="1.5" />
          </button>
          <button type="button" class="btn btn-quiet btn-sm mt-1" :disabled="pi === 0" aria-label="Move point up" @click="move(s.items, pi, -1)"><ArrowUp :size="16" :stroke-width="1.5" /></button>
          <button type="button" class="btn btn-quiet btn-sm mt-1" :disabled="pi === s.items.length - 1" aria-label="Move point down" @click="move(s.items, pi, 1)"><ArrowDown :size="16" :stroke-width="1.5" /></button>
          <button type="button" class="btn btn-quiet btn-sm mt-1" aria-label="Remove point" @click="s.items.splice(pi, 1)"><X :size="16" :stroke-width="1.5" /></button>
          </div>
        </div>
        <button type="button" class="btn btn-quiet btn-sm" @click="addPoint(s)"><Plus :size="16" :stroke-width="1.5" />Add point</button>
      </section>

      <button type="button" class="btn btn-quiet mb-5" @click="addSection"><Plus :size="16" :stroke-width="1.5" />Add heading</button>
      <p class="hint mb-4">Press Enter in a point to start the next one. Empty points are left out when saving.</p>

      <div class="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" class="btn btn-quiet" @click="cancel">Cancel</button>
        <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save update' }}</button>
      </div>
    </form>

    <!-- Reading view, laid out like the slide -->
    <article v-else-if="selected" class="card card-pad">
      <header class="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <h2 class="text-xl font-semibold">{{ titleOf(selected) }}</h2>
          <p class="text-[13px] text-ink-3">{{ fmtDate(selected.date) }}<template v-if="selected.updated_by_name"> · Last changed by {{ selected.updated_by_name }}, {{ fmtDateTime(selected.updated_at) }}</template></p>
        </div>
        <div class="flex gap-2">
          <button class="btn btn-quiet btn-sm" @click="edit(selected)"><Pencil :size="16" :stroke-width="1.5" />Edit</button>
          <button class="btn btn-quiet btn-sm" @click="deleting = selected"><Trash2 :size="16" :stroke-width="1.5" />Delete</button>
        </div>
      </header>
      <ErrorBox :error="saveError" />
      <p v-if="!selected.sections.length" class="text-ink-3">This update is empty. Edit it to add headings and points.</p>
      <section v-for="(s, si) in selected.sections" :key="si" class="mb-6 last:mb-0">
        <h3 v-if="s.title" class="mb-2 font-semibold">{{ s.title }}</h3>
        <ul class="space-y-1.5">
          <li v-for="(p, pi) in s.items" :key="pi" class="flex items-start gap-2.5" :class="p.level ? 'pl-7 text-[14px] text-ink-2' : ''">
            <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full" :class="p.level ? 'border border-ink-3' : 'bg-ink-2'" aria-hidden="true" />
            <span class="min-w-0 flex-1 whitespace-pre-line">
              {{ p.text }}
              <span v-if="p.status === 'done'" class="ml-1 inline-flex translate-y-0.5 items-center gap-1 text-[13px] font-medium text-good"><CircleCheck :size="16" :stroke-width="1.5" />Done</span>
              <span v-else-if="p.status === 'pending'" class="badge badge-tan ml-1">Pending</span>
            </span>
          </li>
        </ul>
      </section>
    </article>

    <div v-else class="card card-pad text-center">
      <p class="mb-3 text-ink-2">No factory updates yet</p>
      <button class="btn mx-auto" @click="startNew"><Plus :size="16" :stroke-width="1.5" />Write the first update</button>
    </div>
  </div>

  <Modal v-if="deleting" title="Delete update" @close="deleting = null">
    <p class="mb-5">Delete {{ titleOf(deleting) }} ({{ fmtDate(deleting.date) }})? It stays in the activity log.</p>
    <div class="flex justify-end gap-2">
      <button class="btn btn-quiet" @click="deleting = null">Cancel</button>
      <button class="btn" :disabled="busy" @click="remove">Delete</button>
    </div>
  </Modal>
</template>
