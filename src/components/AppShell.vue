<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { Activity, Building2, Download, KeyRound, LayoutGrid, LogOut, Menu, Users, X } from 'lucide-vue-next';
import { auth, logout } from '@/auth';
import { api, type Department } from '@/api';

const route = useRoute();
const open = ref(false);
watch(() => route.fullPath, () => (open.value = false));

const isAdmin = computed(() => auth.user?.role === 'admin');
const departments = ref<Department[]>([]);
api<{ departments: Department[] }>('/departments').then((r) => (departments.value = r.departments.filter((d) => d.active)));

const deptLinks = computed(() => (isAdmin.value ? departments.value : auth.department ? [auth.department] : []));
const inDept = (slug: string) => route.path === `/d/${slug}` || route.path.startsWith(`/d/${slug}/`);

async function signOut() {
  await logout();
}
</script>

<template>
  <div data-shell class="min-h-full md:grid md:grid-cols-[248px_minmax(0,1fr)]">
    <!-- Phone top bar -->
    <header class="sticky top-0 z-20 flex h-14 items-center justify-between bg-side px-4 text-side-text md:hidden">
      <span class="flex items-center gap-2 font-semibold text-card"><span><span class="text-page/80">½</span>M</span><span class="font-normal text-side-muted">Operations</span></span>
      <button class="btn btn-sm btn-icon bg-side-2 hover:bg-side-2" :aria-expanded="open" aria-label="Menu" @click="open = !open">
        <X v-if="open" :size="18" :stroke-width="1.5" /><Menu v-else :size="18" :stroke-width="1.5" />
      </button>
    </header>

    <aside
      :class="[open ? 'flex' : 'hidden', 'md:flex']"
      class="flex-col bg-side px-3 pb-4 text-side-text md:sticky md:top-0 md:h-screen"
    >
      <div class="hidden h-16 items-center gap-3 px-3 md:flex">
        <span class="text-[22px] leading-none font-semibold text-card"><span class="text-page/80">½</span>M</span>
        <span class="text-[13px] leading-4 text-side-muted">Half Million<br />Operations</span>
      </div>

      <nav class="flex flex-col gap-0.5 pt-2 md:pt-0">
        <template v-if="isAdmin">
          <RouterLink to="/" class="nav" :class="{ on: route.path === '/' }"><LayoutGrid :size="16" :stroke-width="1.5" />Overview</RouterLink>
          <RouterLink to="/exports" class="nav" :class="{ on: route.path === '/exports' }"><Download :size="16" :stroke-width="1.5" />Exports</RouterLink>
        </template>

        <p class="nav-label">{{ isAdmin ? 'Departments' : 'My department' }}</p>
        <RouterLink v-for="d in deptLinks" :key="d.id" :to="`/d/${d.slug}`" class="nav" :class="{ on: inDept(d.slug) }">
          <span class="flex w-4 justify-center"><span class="h-1.5 w-1.5 rounded-full bg-current opacity-60"></span></span>{{ d.name }}
        </RouterLink>

        <p v-if="!auth.user?.sections" class="nav-label">{{ isAdmin ? 'Administration' : 'More' }}</p>
        <RouterLink v-if="isAdmin" to="/departments" class="nav" :class="{ on: route.path === '/departments' }"><Building2 :size="16" :stroke-width="1.5" />Departments</RouterLink>
        <RouterLink v-if="isAdmin" to="/users" class="nav" :class="{ on: route.path === '/users' }"><Users :size="16" :stroke-width="1.5" />Users</RouterLink>
        <RouterLink v-if="!auth.user?.sections" to="/activity" class="nav" :class="{ on: route.path === '/activity' }"><Activity :size="16" :stroke-width="1.5" />Activity log</RouterLink>
      </nav>

      <div class="mt-auto border-t border-white/15 px-3 pt-4 text-[13px]">
        <p class="font-medium text-card">{{ auth.user?.name }}</p>
        <p class="text-side-muted">{{ isAdmin ? 'Admin' : `${auth.department?.name ?? ''} ${auth.user?.sections ? 'staff' : 'manager'}` }}</p>
        <div class="mt-3 flex gap-4">
          <RouterLink to="/account" class="flex items-center gap-1.5 text-side-text transition-colors hover:text-card"><KeyRound :size="14" :stroke-width="1.5" />Account</RouterLink>
          <button class="flex items-center gap-1.5 text-side-text transition-colors hover:text-card" @click="signOut"><LogOut :size="14" :stroke-width="1.5" />Sign out</button>
        </div>
      </div>
    </aside>

    <main class="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-16 md:px-8 md:pt-8">
      <RouterView :key="route.params.slug as string" />
    </main>
  </div>
</template>

<style scoped>
@reference "../styles/main.css";
.nav {
  @apply flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm text-side-text transition-colors duration-150 ease-hm hover:bg-white/10 hover:text-card;
}
.nav.on { @apply bg-side-2 font-medium text-card; }
.nav-label { @apply px-3 pt-6 pb-2 text-xs text-side-muted; }
.nav-label:first-of-type { @apply pt-4; }
</style>
