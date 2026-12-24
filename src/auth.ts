import { reactive } from 'vue';
import { api, type Department, type User } from './api';

export const auth = reactive({
  user: null as User | null,
  department: null as Department | null,
  loading: true,
});

/** Where this user starts: the overview, their department, or for staff their first tab. */
export const homePath = (user: User, department: Department | null) =>
  user.role === 'admin' ? '/' : `/d/${department?.slug ?? ''}${user.sections ? `/${user.sections[0]}` : ''}`;

/** Staff only open the tabs they were given; everyone else opens all of them. */
export const canOpen = (section: string) => !auth.user?.sections || auth.user.sections.includes(section);

export async function refresh() {
  try {
    const r = await api<{ user: User; department: Department | null }>('/auth/me');
    auth.user = r.user;
    auth.department = r.department;
  } catch {
    auth.user = null;
    auth.department = null;
  } finally {
    auth.loading = false;
  }
}

// Signs in and returns the session without applying it, so the caller can
// move to the right page first and the app never renders a page this role can't load.
export async function login(email: string, password: string) {
  await api('/auth/login', { body: { email, password } });
  return api<{ user: User; department: Department | null }>('/auth/me');
}

export function apply(r: { user: User; department: Department | null }) {
  auth.user = r.user;
  auth.department = r.department;
}

export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  auth.user = null;
  auth.department = null;
}
