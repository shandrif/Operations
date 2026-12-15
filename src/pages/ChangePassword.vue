<script setup lang="ts">
import { ref } from 'vue';
import { api } from '@/api';
import { logout, refresh } from '@/auth';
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
      <PageHeader v-if="!forced" title="Change password" sub="Changing your password signs you out on other devices" />
      <form :class="forced ? '' : 'card max-w-[440px] p-7'" @submit.prevent="submit">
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
