<script setup lang="ts">
import { computed, ref } from 'vue';
import { api } from '@/api';
import { auth, canOpen, logout, refresh } from '@/auth';
import ErrorBox from '@/components/ErrorBox.vue';
import AuthBackdrop from '@/components/AuthBackdrop.vue';
import PageHeader from '@/components/PageHeader.vue';

defineProps<{ forced?: boolean }>();
const current = ref('');
const next = ref('');
const confirm = ref('');
const error = ref<string | null>(null);
const done = ref(false);
const busy = ref(false);

// Optional emails. Account emails (welcome, password reset) always go out.
const ALL = [
  { key: 'weekly', dept: 'roastery', tab: 'weekly', label: 'Weekly roastery report', hint: 'Sunday morning, last week in numbers' },
  { key: 'low_stock', dept: 'roastery', tab: 'stock', label: 'Low stock alert', hint: 'When a stock count puts a group under 7 days on hand' },
  { key: 'orders', dept: 'roastery', tab: 'orders', label: 'Order arrival reminder', hint: 'The day before a green bean order is due' },
  { key: 'wh_alerts', dept: 'inventory', tab: '', label: 'Warehouse stock alert', hint: 'After each On Hand upload: items near stockout and high-priority items' },
] as const;
// A manager only gets their own department's emails, staff those about their tabs; the admin sees them all.
const NOTIFY = computed(() => ALL.filter((n) => auth.user?.role === 'admin' || (n.dept === auth.department?.slug && canOpen(n.tab))));
const notifyError = ref<string | null>(null);
const saving = ref<string | null>(null);
async function setNotify(key: (typeof ALL)[number]['key'], box: HTMLInputElement) {
  const on = box.checked;
  notifyError.value = null;
  saving.value = key;
  try {
    await api('/auth/notify', { method: 'PATCH', body: { [key]: on } });
    await refresh();
  } catch (e) {
    notifyError.value = (e as Error).message;
    box.checked = !on; // show what is actually saved
  } finally {
    saving.value = null;
  }
}

async function submit() {
  error.value = null;
  done.value = false;
  if (next.value !== confirm.value) return (error.value = 'The new passwords do not match');
  busy.value = true;
  try {
    await api('/auth/password', { body: { current: current.value, next: next.value } });
    current.value = next.value = confirm.value = '';
    done.value = true;
    await refresh();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <component :is="forced ? AuthBackdrop : 'div'">
    <div>
      <PageHeader v-if="!forced" title="Account" :sub="auth.user ? `${auth.user.name} · ${auth.user.email}` : undefined" />
      <section v-if="!forced && auth.user && NOTIFY.length" class="card mb-6 max-w-[440px] p-7">
        <h2 class="text-[17px] font-semibold">Email notifications</h2>
        <p class="mt-1 mb-4 text-sm text-ink-2">Emails sent to {{ auth.user.email }}</p>
        <ErrorBox :error="notifyError" />
        <label v-for="n in NOTIFY" :key="n.key" class="flex cursor-pointer items-start gap-3 border-t border-line py-3 first-of-type:border-t-0">
          <input
            type="checkbox"
            class="mt-0.5 h-4 w-4 shrink-0 accent-good"
            :checked="auth.user.notify[n.key]"
            :disabled="saving === n.key"
            @change="setNotify(n.key, $event.target as HTMLInputElement)"
          />
          <span><span class="block text-sm font-medium">{{ n.label }}</span><span class="block text-[13px] text-ink-3">{{ n.hint }}</span></span>
        </label>
      </section>
      <form :class="forced ? '' : 'card max-w-[440px] p-7'" @submit.prevent="submit">
        <template v-if="!forced">
          <h2 class="text-[17px] font-semibold">Change password</h2>
          <p class="mt-1 mb-5 text-sm text-ink-2">Changing your password signs you out on other devices</p>
        </template>
        <template v-if="forced">
          <h1 class="text-2xl font-semibold">Set your password</h1>
          <p class="mt-1 mb-5 text-sm text-ink-2">Replace the temporary password from the admin before you continue</p>
        </template>
        <ErrorBox :error="error" />
        <div v-if="done" class="notice">Password changed</div>
        <div class="field">
          <label class="label" for="cur">{{ forced ? 'Temporary password' : 'Current password' }}</label>
          <input id="cur" v-model="current" class="input" type="password" autocomplete="current-password" required />
        </div>
        <div class="field">
          <label class="label" for="new">New password</label>
          <input id="new" v-model="next" class="input" type="password" autocomplete="new-password" minlength="10" required />
          <span class="hint">At least 10 characters</span>
        </div>
        <div class="field">
          <label class="label" for="conf">Confirm new password</label>
          <input id="conf" v-model="confirm" class="input" type="password" autocomplete="new-password" required />
        </div>
        <div class="flex gap-2">
          <button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Change password' }}</button>
          <button v-if="forced" type="button" class="btn btn-quiet" @click="logout">Sign out</button>
        </div>
      </form>
    </div>
  </component>
</template>
