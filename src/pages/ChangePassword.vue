<script setup lang="ts">
import { ref } from 'vue';
import { api } from '@/api';
import { logout, refresh } from '@/auth';
import ErrorBox from '@/components/ErrorBox.vue';
import PageHeader from '@/components/PageHeader.vue';

defineProps<{ forced?: boolean }>();
const current = ref('');
const next = ref('');
const confirm = ref('');
const error = ref<string | null>(null);
const done = ref(false);
const busy = ref(false);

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
  <div :class="forced ? 'grid min-h-full place-items-center p-6' : ''">
    <div :class="forced ? 'w-full max-w-[400px]' : ''">
      <div v-if="forced" class="mb-8 text-center">
        <p class="inline-grid size-16 place-items-center rounded-[18px] bg-side text-[26px] leading-none font-semibold text-card"><span><span class="text-card/75">½</span>M</span></p>
        <p class="mt-3 text-sm text-ink-2">Half Million Operations</p>
      </div>
      <PageHeader v-else title="Change password" sub="Changing your password signs you out on other devices" />
      <form class="card max-w-[440px] p-7" @submit.prevent="submit">
        <template v-if="forced">
          <h1 class="text-xl font-semibold">Set your password</h1>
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
  </div>
</template>
