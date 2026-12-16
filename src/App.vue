<script setup lang="ts">
import { auth } from './auth';
import AppShell from './components/AppShell.vue';
import Login from './pages/Login.vue';
import ChangePassword from './pages/ChangePassword.vue';
import Count from './pages/Count.vue';

// The warehouse count link opens without signing in.
const isCount = location.pathname.startsWith('/count/');
</script>

<template>
  <Count v-if="isCount" />
  <Login v-else-if="!auth.user" />
  <ChangePassword v-else-if="auth.user.must_change_password" forced />
  <AppShell v-else />
</template>
