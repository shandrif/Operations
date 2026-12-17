<script setup lang="ts">
import { auth } from './auth';
import AppShell from './components/AppShell.vue';
import Login from './pages/Login.vue';
import ChangePassword from './pages/ChangePassword.vue';
</script>

<template>
  <Login v-if="!auth.user" />
  <ChangePassword v-else-if="auth.user.must_change_password" forced />
  <AppShell v-else />
</template>
