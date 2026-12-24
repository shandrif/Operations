import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import {
  cookieOptions,
  createSession,
  deleteSession,
  hashPassword,
  passwordProblem,
  SESSION_COOKIE,
  tempPassword,
  verifyPassword,
} from './auth';
import {
  audit,
  body,
  canSeeDepartment,
  emailOf,
  fail,
  isUniqueError,
  publicUser,
  requireAdmin,
  requireAuth,
  str,
  type AppEnv,
  type Env,
  type UserRow,
} from './lib';
import { cleanSections } from './access';
import roastery from './roastery';
import inventory from './inventory';
import procurement from './procurement';
import { syncPackStock } from './pack-soh';
import { daily, logEmail, sendMail, testMail, TEST_KINDS, type TestKind } from './notify';
import { resetEmail, welcomeEmail } from './emails';

export type { Env } from './lib';

const app = new Hono<AppEnv>().basePath('/api');

// ---------- middleware ----------

// Reject cross-site state-changing requests (defence in depth on top of SameSite cookies).
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('Origin');
    if (origin && origin !== new URL(c.req.url).origin) fail(403, 'Cross-site request blocked.');
  }
  await next();
});

// ---------- auth ----------

app.post('/auth/login', async (c) => {
  const b = await body<{ email?: string; password?: string }>(c);
  const email = emailOf(b.email);
  const password = typeof b.password === 'string' ? b.password : '';

  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const rlKey = `rl:${ip}:${email}`;
  const attempts = Number((await c.env.KV.get(rlKey)) ?? 0);
  if (attempts >= 10) fail(429, 'Too many attempts. Try again in 15 minutes.');

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>();
  const ok = user && user.active && (await verifyPassword(password, user.password_hash));
  if (!ok) {
    await c.env.KV.put(rlKey, String(attempts + 1), { expirationTtl: 900 });
    return fail(401, 'Email or password is incorrect.');
  }
  await c.env.KV.delete(rlKey);

  const token = await createSession(c.env.KV, user.id, user.password_hash);
  setCookie(c, SESSION_COOKIE, token, cookieOptions);
  await c.env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(user.id).run();
  c.set('user', user);
  await audit(c, 'login', 'user', user.id, user.department_id);
  return c.json({ user: publicUser(user) });
});

app.post('/auth/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await deleteSession(c.env.KV, token);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.get('/auth/me', requireAuth, async (c) => {
  const u = c.get('user');
  const department = u.department_id
    ? await c.env.DB.prepare('SELECT * FROM departments WHERE id = ?').bind(u.department_id).first()
    : null;
  return c.json({ user: publicUser(u), department });
});

app.post('/auth/password', requireAuth, async (c) => {
  const u = c.get('user');
  const b = await body<{ current?: string; next?: string }>(c);
  if (!(await verifyPassword(String(b.current ?? ''), u.password_hash))) fail(400, 'Current password is incorrect.');
  const problem = passwordProblem(b.next);
  if (problem) fail(400, problem);
  if (b.next === b.current) fail(400, 'New password must be different.');
  const hash = await hashPassword(b.next!);
  await c.env.DB.prepare(
    "UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(hash, u.id)
    .run();
  // Old sessions end because the hash changed; give this browser a fresh one.
  const old = getCookie(c, SESSION_COOKIE);
  if (old) await deleteSession(c.env.KV, old);
  setCookie(c, SESSION_COOKIE, await createSession(c.env.KV, u.id, hash), cookieOptions);
  await audit(c, 'change_password', 'user', u.id, u.department_id);
  return c.json({ ok: true });
});

// Which optional emails this user gets.
app.patch('/auth/notify', requireAuth, async (c) => {
  const u = c.get('user');
  const b = await body<Record<string, unknown>>(c);
  // Only the settings in the request change, so two quick toggles cannot undo each other.
  const pick = (v: unknown) => (typeof v === 'boolean' ? (v ? 1 : 0) : null);
  const r = await c.env.DB.prepare(
    `UPDATE users SET notify_weekly = COALESCE(?, notify_weekly), notify_low_stock = COALESCE(?, notify_low_stock),
       notify_orders = COALESCE(?, notify_orders), notify_wh_alerts = COALESCE(?, notify_wh_alerts), updated_at = datetime('now')
       WHERE id = ? RETURNING *`,
  )
    .bind(pick(b.weekly), pick(b.low_stock), pick(b.orders), pick(b.wh_alerts), u.id)
    .first<UserRow>();
  await audit(c, 'update', 'email settings', u.id, u.department_id, {
    weekly: !!r!.notify_weekly,
    low_stock: !!r!.notify_low_stock,
    orders: !!r!.notify_orders,
    wh_alerts: !!r!.notify_wh_alerts,
  });
  return c.json({ user: publicUser(r!) });
});

// Everything below needs a signed-in user.
app.use('/departments/*', requireAuth);
app.use('/departments', requireAuth);
app.use('/users/*', requireAuth, requireAdmin);
app.use('/users', requireAuth, requireAdmin);
app.use('/audit', requireAuth);
app.use('/overview', requireAuth, requireAdmin);
app.route('/roastery', roastery);
app.route('/inventory', inventory);
app.route('/procurement', procurement);

// ---------- departments ----------

app.get('/departments', async (c) => {
  const u = c.get('user');
  const sql = `SELECT d.*, m.id AS manager_id, m.name AS manager_name, m.email AS manager_email
               FROM departments d
               LEFT JOIN users m ON m.department_id = d.id AND m.role = 'manager' AND m.active = 1 AND m.sections IS NULL`;
  const { results } =
    u.role === 'admin'
      ? await c.env.DB.prepare(`${sql} ORDER BY d.name`).all()
      : await c.env.DB.prepare(`${sql} WHERE d.id = ?`).bind(u.department_id).all();
  return c.json({ departments: results });
});

app.get('/departments/:slug', async (c) => {
  const d = await c.env.DB.prepare('SELECT * FROM departments WHERE slug = ?')
    .bind(c.req.param('slug'))
    .first<{ id: number }>();
  if (!d || !canSeeDepartment(c, d.id)) return fail(404, 'Department not found.');
  return c.json({ department: d });
});

app.post('/departments', requireAdmin, async (c) => {
  const b = await body(c);
  const name = str(b.name, 'Name', 80);
  const slug = (typeof b.slug === 'string' && b.slug.trim() ? b.slug : name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) fail(400, 'Name must contain letters or numbers.');
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 500) : '';
  try {
    const r = await c.env.DB.prepare('INSERT INTO departments (slug, name, description) VALUES (?, ?, ?) RETURNING *')
      .bind(slug, name, description)
      .first<{ id: number }>();
    await audit(c, 'create', 'department', r!.id, r!.id, { name, slug });
    return c.json({ department: r }, 201);
  } catch (e) {
    if (isUniqueError(e)) fail(409, 'A department with that name already exists.');
    throw e;
  }
});

app.patch('/departments/:id', requireAdmin, async (c) => {
  const id = Number(c.req.param('id'));
  const b = await body(c);
  const current = await c.env.DB.prepare('SELECT * FROM departments WHERE id = ?').bind(id).first<{
    name: string;
    description: string;
    active: number;
  }>();
  if (!current) return fail(404, 'Department not found.');
  const name = b.name !== undefined ? str(b.name, 'Name', 80) : current.name;
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 500) : current.description;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : current.active;
  const r = await c.env.DB.prepare(
    "UPDATE departments SET name = ?, description = ?, active = ?, updated_at = datetime('now') WHERE id = ? RETURNING *",
  )
    .bind(name, description, active, id)
    .first();
  await audit(c, 'update', 'department', id, id, { name, description, active: !!active });
  return c.json({ department: r });
});

// ---------- users (admin) ----------

app.get('/users', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.*, d.name AS department_name FROM users u
     LEFT JOIN departments d ON d.id = u.department_id ORDER BY u.role, d.name, u.name`,
  ).all<UserRow & { department_name: string | null }>();
  return c.json({ users: results.map((u) => ({ ...publicUser(u), department_name: u.department_name })) });
});

app.post('/users', async (c) => {
  const b = await body(c);
  const name = str(b.name, 'Name', 100);
  const email = emailOf(b.email);
  const role = b.role === 'admin' ? 'admin' : 'manager';
  const departmentId = role === 'manager' ? Number(b.department_id) : null;
  if (role === 'manager') {
    const d = await c.env.DB.prepare('SELECT id FROM departments WHERE id = ?').bind(departmentId).first();
    if (!d) fail(400, 'Choose a department for the manager.');
  }
  const sections = b.sections == null ? null : await staffSections(c.env, b.sections, departmentId);
  const password = tempPassword();
  try {
    const r = await c.env.DB.prepare(
      `INSERT INTO users (email, name, password_hash, role, department_id, sections, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, 1) RETURNING *`,
    )
      .bind(email, name, await hashPassword(password), role, departmentId, sections)
      .first<UserRow>();
    await audit(c, 'create', 'user', r!.id, departmentId, { name, email, role: sections ? 'staff' : role, ...(sections ? { sections: JSON.parse(sections) } : {}) });
    const dept = departmentId
      ? await c.env.DB.prepare('SELECT name FROM departments WHERE id = ?').bind(departmentId).first<{ name: string }>()
      : null;
    const emailed = await emailAccount(c.env, c.get('user').id, departmentId, { name, email }, welcomeEmail({ name, email, password, url: c.env.APP_URL, department: dept?.name ?? null }), 'welcome');
    return c.json({ user: publicUser(r!), temporary_password: password, emailed }, 201);
  } catch (e) {
    if (String(e).includes('users_one_manager_per_dept') || String(e).includes('users.department_id'))
      fail(409, 'This department already has an active manager. Deactivate them first.');
    if (isUniqueError(e)) fail(409, 'A user with that email already exists.');
    throw e;
  }
});

app.patch('/users/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const me = c.get('user');
  const b = await body(c);
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
  if (!u) return fail(404, 'User not found.');
  if (id === me.id && b.active === false) fail(400, 'You cannot deactivate your own account.');
  const name = b.name !== undefined ? str(b.name, 'Name', 100) : u.name;
  const email = b.email !== undefined ? emailOf(b.email) : u.email;
  const active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
  let departmentId = u.department_id;
  // Staff stay in their department, and stay staff: only their tabs change.
  const sections = u.sections && b.sections !== undefined ? await staffSections(c.env, b.sections, u.department_id) : u.sections;
  if (u.role === 'manager' && !u.sections && b.department_id !== undefined) {
    departmentId = Number(b.department_id);
    const d = await c.env.DB.prepare('SELECT id FROM departments WHERE id = ?').bind(departmentId).first();
    if (!d) fail(400, 'Department not found.');
  }
  try {
    const r = await c.env.DB.prepare(
      "UPDATE users SET name = ?, email = ?, active = ?, department_id = ?, sections = ?, updated_at = datetime('now') WHERE id = ? RETURNING *",
    )
      .bind(name, email, active, departmentId, sections, id)
      .first<UserRow>();
    await audit(c, 'update', 'user', id, departmentId, { name, email, active: !!active, department_id: departmentId, ...(sections ? { sections: JSON.parse(sections) } : {}) });
    return c.json({ user: publicUser(r!) });
  } catch (e) {
    if (String(e).includes('users_one_manager_per_dept') || String(e).includes('users.department_id'))
      fail(409, 'That department already has an active manager.');
    if (isUniqueError(e)) fail(409, 'A user with that email already exists.');
    throw e;
  }
});

app.post('/users/:id/reset-password', async (c) => {
  const id = Number(c.req.param('id'));
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
  if (!u) return fail(404, 'User not found.');
  const password = tempPassword();
  await c.env.DB.prepare(
    "UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = datetime('now') WHERE id = ?",
  )
    .bind(await hashPassword(password), id)
    .run();
  await audit(c, 'reset_password', 'user', id, u.department_id, { name: u.name, email: u.email });
  const emailed = u.active
    ? await emailAccount(c.env, c.get('user').id, u.department_id, u, resetEmail({ name: u.name, email: u.email, password, url: c.env.APP_URL }), 'password reset')
    : false;
  return c.json({ temporary_password: password, emailed });
});

/** Send one test email of the chosen kind to this user, whatever their notification settings. */
app.post('/users/:id/test-email', async (c) => {
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(c.req.param('id'))).first<UserRow>();
  if (!u) return fail(404, 'User not found.');
  const kind = (await body(c)).kind as TestKind;
  if (!TEST_KINDS.includes(kind)) fail(400, 'Choose which email to send.');
  const mail = await testMail(c.env, kind, u.name, new Date());
  const to = { name: u.name, email: u.email };
  const sent = await sendMail(c.env, to, mail);
  if (sent) await logEmail(c.env, u.department_id, c.get('user').id, `test ${kind}`, [to], mail.subject);
  return c.json({ sent, subject: mail.subject });
});

/** The tabs ticked for a staff account, as stored. Only the Roastery has staff. */
async function staffSections(env: Env, v: unknown, departmentId: number | null) {
  const d = await env.DB.prepare("SELECT id FROM departments WHERE id = ? AND slug = 'roastery'").bind(departmentId).first();
  if (!d) fail(400, 'Staff accounts are for the Roastery only.');
  const s = cleanSections(v);
  if (!s) return fail(400, 'Choose at least one tab.');
  return JSON.stringify(s);
}

/** Email a user their sign-in details; the admin still sees the password in case it does not arrive. */
async function emailAccount(env: Env, adminId: number, deptId: number | null, to: { name: string; email: string }, mail: ReturnType<typeof welcomeEmail>, kind: string) {
  const ok = await sendMail(env, { name: to.name, email: to.email }, mail);
  if (ok) await logEmail(env, deptId, adminId, kind, [to], mail.subject);
  return ok;
}

// ---------- audit log ----------

app.get('/audit', async (c) => {
  const u = c.get('user');
  if (u.sections) return fail(403, 'Your account does not include this.');
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 100), 1), 5000);
  const offset = Math.max(Number(c.req.query('offset') ?? 0), 0);
  const deptFilter = u.role === 'admin' ? c.req.query('department_id') : String(u.department_id);
  const where = deptFilter ? 'WHERE a.department_id = ?' : '';
  const stmt = c.env.DB.prepare(
    `SELECT a.id, a.at, a.action, a.entity, a.entity_id, a.details, a.department_id,
            u.name AS user_name, u.email AS user_email, d.name AS department_name
     FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN departments d ON d.id = a.department_id
     ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
  );
  const { results } = await (deptFilter ? stmt.bind(Number(deptFilter), limit, offset) : stmt.bind(limit, offset)).all();
  return c.json({ entries: results });
});

// ---------- admin overview ----------

app.get('/overview', async (c) => {
  const [depts, users, activity] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) AS n, SUM(active) AS active FROM departments'),
    c.env.DB.prepare("SELECT COUNT(*) AS n, SUM(active) AS active, SUM(role = 'manager' AND active AND sections IS NULL) AS managers FROM users"),
    c.env.DB.prepare(
      `SELECT d.id, d.name, d.slug, COUNT(a.id) AS actions_7d, MAX(a.at) AS last_activity
       FROM departments d LEFT JOIN audit_log a ON a.department_id = d.id AND a.at >= datetime('now', '-7 days')
       GROUP BY d.id ORDER BY d.name`,
    ),
  ]);
  return c.json({
    departments: depts.results[0],
    users: users.results[0],
    activity: activity.results,
  });
});

// ---------- errors ----------

app.notFound((c) => c.json({ error: 'Not found.' }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(daily(env, new Date(event.scheduledTime)));
    // Packaging stock from the latest On Hand report, in case an upload's own sync did not run.
    ctx.waitUntil(syncPackStock(env, null).catch((e) => console.error('packaging stock sync failed', e)));
  },
} satisfies ExportedHandler<Env>;
