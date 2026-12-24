import { createRouter, createWebHistory } from 'vue-router';
import { auth, canOpen, homePath } from './auth';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/Overview.vue'), meta: { admin: true } },
    { path: '/departments', component: () => import('./pages/Departments.vue'), meta: { admin: true } },
    { path: '/users', component: () => import('./pages/Users.vue'), meta: { admin: true } },
    { path: '/exports', component: () => import('./pages/Exports.vue'), meta: { admin: true } },
    { path: '/activity', component: () => import('./pages/Activity.vue') },
    { path: '/account', component: () => import('./pages/ChangePassword.vue') },
    { path: '/d/:slug/:section?', component: () => import('./pages/DepartmentHome.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

// Managers have no admin pages: send them to their department. Staff only have their tabs and their account.
router.beforeEach((to) => {
  if (auth.user && to.meta.admin && auth.user.role !== 'admin') return homePath(auth.user, auth.department);
  if (auth.user?.sections && (to.path === '/activity' || (to.params.slug && !canOpen(String(to.params.section ?? ''))))) return homePath(auth.user, auth.department);
});

// After a deploy, a page opened earlier asks for screen files that no longer exist: load the new version instead.
// Once per minute at most, so a real outage cannot make the page reload in a loop.
function reloadForNewVersion(to?: string) {
  const last = Number(sessionStorage.getItem('reloaded-for-version') || 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem('reloaded-for-version', String(Date.now()));
  if (to) location.assign(to);
  else location.reload();
  return true;
}
// A screen file that fails outside a route change (a tab inside a page): reload where we are. Deferred so that during
// a route change router.onError below goes first and opens the page that was asked for.
window.addEventListener('vite:preloadError', () => setTimeout(() => reloadForNewVersion(), 0));
router.onError((err, to) => {
  if (/dynamically imported module|Importing a module script failed|module script/i.test(String(err?.message))) reloadForNewVersion(to.fullPath);
});

export default router;
