<script setup lang="ts">
// The AI assistant (Admin only): asks the API (worker/assistant.ts) with the question, what is on screen and a
// Warehouse snapshot, and shows the answer with where it came from. 30 questions a day for the whole app.
import { nextTick, ref } from 'vue';
import { useRoute } from 'vue-router';
import { MessageCircleQuestion, Send, X } from 'lucide-vue-next';
import { api } from '@/api';

interface Turn { q: string; a: string; source: string | null; error?: boolean }

const route = useRoute();
const open = ref(false);
const text = ref('');
const busy = ref(false);
const turns = ref<Turn[]>([]);
const usage = ref<{ used: number; limit: number } | null>(null);
const list = ref<HTMLElement | null>(null);

const SUGGESTIONS = [
  'How did the roastery do last week?',
  'Which green beans will run out first?',
  'What are the warehouse priorities right now?',
  'Forecast next week’s roasting from the last 8 weeks',
];

async function show() {
  open.value = true;
  usage.value = await api<{ used: number; limit: number }>('/assistant/usage').catch(() => null);
}

// What the person has open: the page's own text, without the panel.
function screen() {
  const main = document.querySelector('main');
  const t = (main?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim();
  return `Page: ${document.title} (${route.path})\n${t.slice(0, 6000)}`;
}

async function ask(q: string) {
  q = q.trim();
  if (!q || busy.value) return;
  busy.value = true;
  text.value = '';
  const turn: Turn = { q, a: '', source: null };
  turns.value.push(turn);
  await nextTick();
  list.value?.scrollTo({ top: list.value.scrollHeight, behavior: 'smooth' });
  try {
    let warehouse = '';
    try {
      warehouse = await (await import('@/departments/inventory/export')).warehouseContext(q);
    } catch (e) {
      console.error('warehouse snapshot failed', e);
      warehouse = 'Warehouse snapshot: not available right now.';
    }
    const history = turns.value.slice(0, -1).filter((t) => !t.error).slice(-3).map((t) => ({ q: t.q, a: t.a }));
    const r = await api<{ answer: string; source: string | null; used: number; limit: number }>('/assistant', {
      body: { question: q, context: `${screen()}\n\n${warehouse}`, history },
    });
    turns.value[turns.value.length - 1] = { q, a: r.answer, source: r.source };
    usage.value = { used: r.used, limit: r.limit };
  } catch (e) {
    turns.value[turns.value.length - 1] = { q, a: (e as Error).message, source: null, error: true };
  } finally {
    busy.value = false;
    await nextTick();
    list.value?.scrollTo({ top: list.value.scrollHeight, behavior: 'smooth' });
  }
}
</script>

<template>
  <button v-if="!open" class="btn btn-accent fixed right-6 bottom-6 z-30 shadow-sm" @click="show">
    <MessageCircleQuestion :size="16" :stroke-width="1.5" />Ask
  </button>

  <aside v-else class="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-line bg-card sm:w-[440px]" aria-label="Assistant">
    <header class="flex h-16 shrink-0 items-center gap-3 border-b border-line px-5">
      <div class="mr-auto">
        <h2 class="text-[15px] font-medium">Ask about any department</h2>
        <p class="text-[12px] text-ink-3">
          <template v-if="usage">{{ Math.max(0, usage.limit - usage.used) }} of {{ usage.limit }} questions left today</template>
          <template v-else>Answers from the live data</template>
        </p>
      </div>
      <button class="btn btn-quiet btn-sm btn-icon" aria-label="Close" @click="open = false"><X :size="16" :stroke-width="1.5" /></button>
    </header>

    <div ref="list" class="flex-1 space-y-5 overflow-y-auto px-5 py-5">
      <div v-if="!turns.length">
        <p class="mb-3 text-[14px] text-ink-2">Ask about roasting, stock, orders, B2B or the warehouse. Answers come from the live data and say where they come from.</p>
        <div class="flex flex-col items-start gap-2">
          <button v-for="s in SUGGESTIONS" :key="s" class="rounded-lg border border-line px-3 py-2 text-left text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink" @click="ask(s)">{{ s }}</button>
        </div>
      </div>
      <div v-for="(t, i) in turns" :key="i" class="space-y-2">
        <p class="ml-auto w-fit max-w-[85%] rounded-xl bg-raised px-3 py-2 text-[14px]">{{ t.q }}</p>
        <p v-if="!t.a" class="text-[14px] text-ink-3">Looking at the data…</p>
        <template v-else>
          <p class="text-[14px] leading-relaxed whitespace-pre-wrap" :class="t.error ? 'text-bad' : ''">{{ t.a }}</p>
          <p v-if="t.source" class="text-[12px] text-ink-3">Source: {{ t.source }}</p>
        </template>
      </div>
    </div>

    <form class="flex shrink-0 items-end gap-2 border-t border-line p-4" @submit.prevent="ask(text)">
      <textarea
        v-model="text"
        class="input max-h-32 min-h-10 flex-1 resize-none py-2"
        rows="1"
        maxlength="1000"
        placeholder="Ask a question"
        aria-label="Question"
        @keydown.enter.exact.prevent="ask(text)"
      />
      <button class="btn btn-accent btn-icon" :disabled="busy || !text.trim()" aria-label="Send"><Send :size="16" :stroke-width="1.5" /></button>
    </form>
  </aside>
</template>
