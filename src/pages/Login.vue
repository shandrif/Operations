<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { apply, login } from '@/auth';
import ErrorBox from '@/components/ErrorBox.vue';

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
  <div class="grid min-h-full place-items-center p-6">
    <div class="w-full max-w-[400px]">
      <div class="mb-8 text-center">
        <p class="inline-grid size-16 place-items-center rounded-[18px] bg-side text-[26px] leading-none font-semibold text-card"><span><span class="text-card/75">½</span>M</span></p>
        <p class="mt-3 text-sm text-ink-2">Half Million Operations</p>
      </div>
      <form class="card p-7" @submit.prevent="submit">
        <h1 class="mb-5 text-xl font-semibold">Sign in</h1>
        <ErrorBox :error="error" />
        <div class="field">
          <label class="label" for="email">Email</label>
          <input id="email" v-model="email" class="input" type="email" autocomplete="username" required />
        </div>
        <div class="field">
          <label class="label" for="password">Password</label>
          <input id="password" v-model="password" class="input" type="password" autocomplete="current-password" required />
        </div>
        <button class="btn mt-2 h-10 w-full" :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
        <p class="mt-4 text-center text-[13px] text-ink-3">Forgot your password? Ask the admin to reset it</p>
      </form>
    </div>
  </div>
</template>
