<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { apply, login } from '@/auth';
import ErrorBox from '@/components/ErrorBox.vue';
import AuthBackdrop from '@/components/AuthBackdrop.vue';

const router = useRouter();
const email = ref('');
const password = ref('');
const error = ref<string | null>(null);
const busy = ref(false);

async function submit() {
  busy.value = true;
  error.value = null;
  try {
    const r = await login(email.value, password.value);
    await router.replace(r.user.role === 'admin' ? '/' : `/d/${r.department?.slug ?? ''}`);
    apply(r);
  } catch (e) {
    error.value = (e as Error).message;
    busy.value = false;
  }
}
</script>

<template>
  <AuthBackdrop>
    <form @submit.prevent="submit">
      <h1 class="mb-1 text-2xl font-semibold">Sign in</h1>
      <p class="mb-6 text-sm text-ink-2">Use the account the admin made for you</p>
      <ErrorBox :error="error" />
      <div class="field">
        <label class="label" for="email">Email</label>
        <input id="email" v-model="email" class="input h-11" type="email" autocomplete="username" required />
      </div>
      <div class="field">
        <label class="label" for="password">Password</label>
        <input id="password" v-model="password" class="input h-11" type="password" autocomplete="current-password" required />
      </div>
      <button class="btn mt-2 h-11 w-full" :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
      <p class="mt-4 text-center text-[13px] text-balance text-ink-3">Forgot your password? Ask the admin to reset it</p>
    </form>
  </AuthBackdrop>
</template>
