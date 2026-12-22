<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { fmt } from '@/format';
import { openItem, useEngine } from './engine';
import { en } from './engine/labels';

// One workflow decision (artifact wfCard + bindWf): purchase request, delivery plan or stock action, its history,
// and the actions the current role can take on it. Saves the same document the artifact saves.
const props = defineProps<{ r: any }>();
const emit = defineEmits<{ saved: [msg: string] }>();
const { engine, version } = useEngine();
const router = useRouter();

const note = ref('');
const refNo = ref('');
const prno = ref('');
const qty = ref<number>(+props.r.qty || 0);
const err = ref('');
const busy = ref(false);

const v = computed(() => {
  version.value;
  const E = engine.value;
  if (!E) return null;
  const r = props.r;
  const a = E.IT[r.i];
  const c = E.costOf(r.i);
  const ai = r.type === 'plan' && a ? E.planAI(a, r.parts, r.w, r.po) : null;
  return {
    a,
    c,
    ai,
    type: en(E.WFT[r.type]),
    status: en(E.WFST[r.st]) || r.st,
    name: E.itemName(r.i, r),
    held: !a && E.HOLDL.some((l: any) => l.i === r.i),
    wh: r.po ? E.whn(r.w) : '',
    can: E.wfCan(r) as [string, string, string, string][],
    hist: (r.hist || []).map((x: any) => ({
      who: x[0] === 'ai' ? 'System' : E.rname(x[0]) || x[0],
      act: x[1] === 'رفع آلي من النظام' ? 'raised automatically' : x[1],
      note: x[2],
      at: String(x[3] || '')
        .slice(0, 16)
        .replace('T', ' '),
    })),
  };
});
const showQty = computed(() => props.r.type === 'pr' && props.r.st === 'pr');
const showRef = computed(() => (props.r.type === 'pr' || props.r.type === 'act') && ['pr', 'wh', 'fin', 'cx'].includes(props.r.st));
const showPrno = computed(() => props.r.type === 'pr' && props.r.st === 'ok');
const tone = computed(() => (props.r.st === 'ok' || props.r.st === 'done' ? '' : props.r.st === 'rej' ? 'badge-bad' : 'badge-tan'));

// bindWf's click handler, reading this card's fields instead of the DOM.
async function act(k: string) {
  const E = engine.value;
  if (!E) return;
  err.value = '';
  const r = JSON.parse(JSON.stringify(E.store.wf[props.r.id]));
  if ((k === 'back' || k === 'rej') && !note.value.trim()) return void (err.value = 'Write the reason for returning or rejecting.');
  if (k === 'ok' && (r.type === 'pr' || r.type === 'act')) {
    const rf = refNo.value.trim();
    if (!rf) return void (err.value = 'Enter the approval reference (approval no. or approver). Approval happened outside the app.');
    r.ref = rf;
    if (showQty.value && +qty.value > 0) r.qty = +qty.value;
    E.wfStep(r, 'recorded approval: ' + rf, note.value, 'ok');
  }
  busy.value = true;
  try {
    if (k === 'rej') {
      E.wfStep(r, 'rejected', note.value, 'rej');
      r.snap = E.SNAPD();
    }
    if (k === 'ok' && r.type === 'plan') {
      E.wfStep(r, 'approved the plan', note.value, 'ok');
      await E.applyPlan(r);
    }
    if (k === 'back') E.wfStep(r, 'returned', note.value, 'pr');
    if (k === 'resub') E.wfStep(r, 'resubmitted', note.value, 'wh');
    if (k === 'done') {
      const pn = prno.value;
      if (pn) r.prno = pn;
      E.wfStep(r, 'executed', note.value || pn, 'done');
    }
    const m = await E.wfSave(r);
    if (k === 'ok' && r.type === 'plan') E.refresh();
    else version.value++;
    emit('saved', `${en(E.WFT[r.type])}: ${en(E.WFST[r.st])} — ${E.savedTxt(m)}`);
  } catch (e) {
    err.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="v" class="card card-pad">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="font-semibold">
          <span class="badge mr-1 align-middle">{{ v.type }}</span>
          {{ v.name }} <span class="code">{{ r.i }}</span>
          <span v-if="!v.a" class="badge badge-tan ml-1 align-middle">{{ v.held ? 'Pending decision — outside calculations' : 'Outside calculations' }}</span>
        </p>
        <p v-if="r.po" class="mt-1 text-[13px] text-ink-2">
          <span class="code">{{ r.po }}</span> to {{ v.wh }}
        </p>
      </div>
      <span class="badge" :class="tone">{{ v.status }}</span>
    </div>
    <p v-if="r.src === 'ai'" class="mt-2 text-[13px] text-ink-3">Raised automatically by the system because stock + open POs cover less than 90 days.</p>

    <dl v-if="r.type === 'pr'" class="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div>
        <dt class="text-[13px] text-ink-2">Requested qty {{ v.a?.u || '' }}</dt>
        <dd class="font-medium tabular-nums">{{ fmt(r.qty) }}</dd>
      </div>
      <div>
        <dt class="text-[13px] text-ink-2">Cover when raised (d)</dt>
        <dd class="font-medium tabular-nums">{{ engine?.covT(r.cov) }}</dd>
      </div>
      <div>
        <dt class="text-[13px] text-ink-2">Estimated value (SAR)</dt>
        <dd class="font-medium tabular-nums">
          {{ v.c ? fmt(r.qty * v.c) : '—' }}
        </dd>
      </div>
      <div v-if="r.prno">
        <dt class="text-[13px] text-ink-2">Oracle PR no.</dt>
        <dd class="font-medium">{{ r.prno }}</dd>
      </div>
    </dl>
    <dl v-if="r.type === 'act'" class="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
      <div>
        <dt class="text-[13px] text-ink-2">Proposed action</dt>
        <dd class="font-medium">{{ r.actName || '' }}</dd>
      </div>
      <div>
        <dt class="text-[13px] text-ink-2">Qty</dt>
        <dd class="font-medium tabular-nums">{{ fmt(r.qty) }}</dd>
      </div>
      <div>
        <dt class="text-[13px] text-ink-2">Value (SAR)</dt>
        <dd class="font-medium tabular-nums">
          {{ v.c && r.qty ? fmt(r.qty * v.c) : '—' }}
        </dd>
      </div>
    </dl>
    <template v-if="r.type === 'plan'">
      <div class="mt-3 overflow-x-auto">
        <table class="table max-w-sm">
          <thead>
            <tr>
              <th class="num">Date</th>
              <th class="num">Qty</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, k) in r.parts" :key="k">
              <td class="num">
                {{ p[1] }}<span v-if="p[2]" class="block text-xs text-ink-3">was {{ p[2] }}</span>
              </td>
              <td class="num">{{ fmt(p[0]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="v.ai" class="mt-3 rounded-lg px-4 py-3 text-sm" :class="v.ai.st === 'ok' ? 'bg-good-soft text-[#1f6655]' : 'bg-bad-soft text-bad'">
        <span class="font-medium">System analysis:</span> {{ v.ai.msg }}
        <template v-if="v.ai.val != null">
          <br />Plan value: {{ fmt(v.ai.val) }} SAR<template v-if="v.ai.earlyVal"> · value above need on arrival: {{ fmt(v.ai.earlyVal) }}</template
          ><template v-if="v.ai.hold"> · estimated extra holding cost: {{ fmt(v.ai.hold) }}</template>
        </template>
      </p>
    </template>

    <details v-if="v.hist.length" class="mt-3 text-[13px] text-ink-2">
      <summary class="cursor-pointer text-ink-3">Decision history ({{ v.hist.length }})</summary>
      <ul class="mt-2 space-y-1">
        <li v-for="(h, k) in v.hist" :key="k">
          {{ h.who }} — {{ h.act }}<template v-if="h.note">: {{ h.note }}</template>
          <span class="text-ink-3 tabular-nums">{{ h.at }}</span>
        </li>
      </ul>
    </details>

    <div v-if="v.can.length" class="mt-4 flex flex-wrap items-end gap-2">
      <label v-if="showQty" class="flex flex-col gap-1 text-[13px] text-ink-2"
        >Qty<input v-model.number="qty" type="number" class="input h-8 w-28 text-right tabular-nums"
      /></label>
      <input v-if="showRef" v-model="refNo" class="input h-8 w-full sm:w-56" placeholder="Approval reference (no. / approver) — required" aria-label="Approval reference" />
      <input v-if="showPrno" v-model="prno" class="input h-8 w-40" placeholder="Oracle PR no." aria-label="Oracle PR number" />
      <input v-model="note" class="input h-8 min-w-[180px] flex-1" placeholder="Note / reason" aria-label="Note or reason" />
      <button v-for="[k, l, cls] in v.can" :key="k" class="btn btn-sm" :class="cls === 'ghost' ? 'btn-quiet' : ''" :disabled="busy" @click="act(k)">
        {{ l }}
      </button>
    </div>
    <p v-else class="mt-3 text-[13px] text-ink-3">No action needed from your role on this decision.</p>
    <p v-if="err" class="mt-2 text-[13px] text-bad">{{ err }}</p>

    <button v-if="v.a" class="mt-3 text-[13px] text-good hover:text-ink" @click="openItem(r.i)">Item card</button>
    <button v-else class="mt-3 text-[13px] text-good hover:text-ink" @click="router.push({ path: '/d/inventory/decisions', query: { tab: 'hold' } })">Pending-decision list</button>
  </div>
</template>
