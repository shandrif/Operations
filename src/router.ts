import { createRouter, createWebHistory } from 'vue-router';
import { auth } from './auth';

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
    // Rendered by App.vue without the shell; the route only stops the redirect below.
    { path: '/count/:token', component: () => import('./pages/Count.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

// Managers have no admin pages: send them to their department.
router.beforeEach((to) => {
  if (auth.user && to.meta.admin && auth.user.role !== 'admin') return `/d/${auth.department?.slug ?? ''}`;
});

export default router;
