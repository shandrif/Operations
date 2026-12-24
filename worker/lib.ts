import type { Context, Next } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { SESSION_COOKIE, deleteSession, readSession, sessionMatches } from './auth';

export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  ASSETS: Fetcher;
  /** Brevo API key, a Worker secret. Without it emails are skipped. */
  BREVO_API_KEY?: string;
  /** Brevo sender id (the active "Half million" sender). */
  BREVO_SENDER_EMAIL: string;
  /** Set to "1" to have Brevo accept but not deliver emails (testing). */
  BREVO_SANDBOX?: string;
  /** Public address of the app, used in email links. */
  APP_URL: string;
}

export interface UserRow {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  role: 'admin' | 'manager';
  department_id: number | null;
  /** JSON list of the tabs a staff account may open; null for admins and managers, who are not limited. */
  sections: string | null;
  active: number;
  must_change_password: number;
  last_login_at: string | null;
  created_at: string;
  notify_weekly: number;
  notify_low_stock: number;
  notify_orders: number;
  notify_wh_alerts: number;
}

export type AppEnv = { Bindings: Env; Variables: { user: UserRow; deptId: number } };
export type Ctx = Context<AppEnv>;


// ---------- helpers ----------

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 502, message: string) => {
  throw new HTTPException(status, { message });
};

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    department_id: u.department_id,
    sections: u.sections ? (JSON.parse(u.sections) as string[]) : null,
    active: !!u.active,
    must_change_password: !!u.must_change_password,
    last_login_at: u.last_login_at,
    created_at: u.created_at,
    notify: { weekly: !!u.notify_weekly, low_stock: !!u.notify_low_stock, orders: !!u.notify_orders, wh_alerts: !!u.notify_wh_alerts },
  };
}

export async function body<T = Record<string, unknown>>(c: Ctx): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return fail(400, 'Invalid JSON body.');
  }
}

export const str = (v: unknown, field: string, max = 200) => {
  if (typeof v !== 'string' || !v.trim()) fail(400, `${field} is required.`);
  const s = (v as string).trim();
  if (s.length > max) fail(400, `${field} is too long.`);
  return s;
};

export const emailOf = (v: unknown) => {
  const e = str(v, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, 'Email is not valid.');
  return e;
};

export async function audit(
  c: Ctx,
  action: string,
  entity: string,
  entityId: number | null,
  departmentId: number | null,
  details?: unknown,
) {
  const user = c.get('user');
  await c.env.DB.prepare(
    'INSERT INTO audit_log (user_id, department_id, action, entity, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(user?.id ?? null, departmentId, action, entity, entityId, details ? JSON.stringify(details) : null)
    .run();
}

export const isUniqueError = (e: unknown) => String((e as Error)?.message ?? e).includes('UNIQUE');

// ---------- middleware ----------

export async function requireAuth(c: Ctx, next: Next) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return fail(401, 'Not signed in.');
  const session = await readSession(c.env.KV, token);
  if (!session) return fail(401, 'Session expired.');
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(session.userId).first<UserRow>();
  if (!user || !user.active || !(await sessionMatches(session, user.password_hash))) {
    await deleteSession(c.env.KV, token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return fail(401, 'Session expired.');
  }
  c.set('user', user);
  // Until the temporary password is changed, only the password and session routes work.
  const path = new URL(c.req.url).pathname;
  if (user.must_change_password && !['/api/auth/me', '/api/auth/password', '/api/auth/logout'].includes(path)) {
    return fail(403, 'Please change your password first.');
  }
  await next();
}

export async function requireAdmin(c: Ctx, next: Next) {
  if (c.get('user').role !== 'admin') return fail(403, 'Admin only.');
  await next();
}

/** Department ids the current user may see: all for admin, their own for a manager or staff. */
export function canSeeDepartment(c: Ctx, departmentId: number) {
  const u = c.get('user');
  return u.role === 'admin' || u.department_id === departmentId;
}

