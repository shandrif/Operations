<script setup lang="ts">
// Preview-only copy of the sign-in form (no submit)
defineProps<{ dark?: boolean }>();
</script>
<template>
  <form class="w-full" @submit.prevent>
    <h1 class="mb-1 text-2xl font-semibold" :class="dark ? 'text-card' : 'text-ink'">Sign in</h1>
    <p class="mb-6 text-sm" :class="dark ? 'text-side-muted' : 'text-ink-2'">Use the account the admin made for you</p>
    <div class="field">
      <label class="label" :class="dark ? '!text-side-text' : ''" for="email">Email</label>
      <input id="email" class="input h-11" type="email" value="a.haleem@halfm.sa" />
    </div>
    <div class="field">
      <label class="label" :class="dark ? '!text-side-text' : ''" for="password">Password</label>
      <input id="password" class="input h-11" type="password" value="password12345" />
    </div>
    <button class="btn mt-2 h-11 w-full" :class="dark ? '!bg-card !text-ink' : ''">Sign in</button>
    <p class="mt-4 text-center text-[13px]" :class="dark ? 'text-side-muted' : 'text-ink-3'">Forgot your password? Ask the admin to reset it</p>
  </form>
</template>
