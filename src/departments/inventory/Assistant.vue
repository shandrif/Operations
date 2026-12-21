<script setup lang="ts">
import { computed, ref } from 'vue';
import { Send } from 'lucide-vue-next';
import { fmtDate } from '@/format';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';

// The artifact's "Inventory assistant" tab (renderAI, askAI, localAnswer). Claude is not available in the app, so
// askAI gives the artifact's local answers: the quick questions are computed from the engine, free questions get the
// artifact's reply that they need Claude. Answers are plain text (rendered as text, never as HTML).
const { engine, version } = useEngine();
const tick = ref(0);
const text = ref('');
const busy = ref(false);

const view = computed(() => {
  version.value;
  tick.value;
  const E = engine.value;
  if (!E) return null;
  const msgs = (E.AI.msgs as any[]).map((m) => ({
    ...m,
    content: String(m.content ?? '').replace(/،/g, ','), // the artifact joins some English answers with an Arabic comma
    refs: (m.refs || []).slice(0, 8).map((i: string) => ({ i, n: E.IT[i] ? E.nmTxt(E.IT[i]) : i, known: !!E.IT[i] })),
  }));
  return {
    quick: E.AIQ as [string, string][],
    msgs: msgs.reverse(),
    snap: E.SNAPD() as string,
    role: E.ROLE ? en(E.ROLES[E.ROLE]) : '',
    roleQ: E.ROLEQ[E.ROLE] ? en(E.ROLEQ[E.ROLE]) : '',
  };
});

async function ask(q: string, quick?: string) {
  if (busy.value || !q.trim()) return;
  busy.value = true;
  try {
    await engine.value!.askAI(q, quick);
    if (!quick) text.value = '';
  } finally {
    busy.value = false;
    tick.value++;
  }
}
</script>

<template>
  <div v-if="view" class="card card-pad">
    <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="text-[17px] font-semibold">Inventory assistant</h2>
      <span class="text-[13px] text-ink-3">Answers use the available data · execution needs approval</span>
    </div>
    <p v-if="view.roleQ" class="mb-4 text-sm text-ink-2"><span class="font-medium text-ink">{{ view.role }}</span> · {{ view.roleQ }}</p>

    <div class="mb-4 flex flex-wrap gap-2">
      <button v-for="[q, k] in view.quick" :key="k" class="btn btn-quiet btn-sm" :disabled="busy" @click="ask(q, k)">{{ q }}</button>
    </div>
    <form class="flex gap-2" @submit.prevent="ask(text)">
      <label class="sr-only" for="aiin">Question</label>
      <input id="aiin" v-model="text" class="input min-w-0 flex-1" placeholder="Ask about an item, warehouse or supplier…" />
      <button class="btn gap-2" type="submit" :disabled="busy || !text.trim()"><Send :size="14" :stroke-width="1.5" />Send</button>
    </form>

    <div class="mt-6 flex flex-col gap-3">
      <template v-for="(m, j) in view.msgs" :key="view.msgs.length - j">
        <div v-if="m.role === 'user'" class="rounded-lg bg-raised px-4 py-3 text-sm"><span class="font-medium">You</span> <span class="text-ink-2">{{ m.content }}</span></div>
        <div v-else class="rounded-lg border border-line px-4 py-3">
          <p class="text-sm whitespace-pre-wrap">{{ m.content }}</p>
          <div v-if="m.refs.length" class="mt-3 flex flex-wrap gap-2">
            <button v-for="r in m.refs" :key="r.i" class="badge cursor-pointer hover:bg-line" :disabled="!r.known" @click="openItem(r.i)">{{ r.n }}</button>
          </div>
          <p class="hint mt-2">Source: model data · snapshot {{ fmtDate(view.snap) }}{{ m.src === 'local' ? ' · computed directly' : '' }}</p>
        </div>
      </template>
      <p v-if="!view.msgs.length" class="text-sm text-ink-3">Pick a quick question or type yours.</p>
    </div>
  </div>
</template>
