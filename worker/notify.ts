// Sending email through Brevo, and the roastery alerts that use it.
import type { Env } from './lib';
import { whAlertKey, type WhAlertItem } from './wh-alert';
import { daysOnHand, addDays, weekStart } from './roastery-calc';
import {
  asTest,
  lowStockChange,
  lowStockEmail,
  orderReminderEmail,
  riyadhDate,
  testEmail,
  warehouseAlertEmail,
  weeklyEmail,
  type DueOrder,
  type LowGroup,
  type Mail,
} from './emails';

export const LOW_DAYS = 7;
type Kind = 'notify_weekly' | 'notify_low_stock' | 'notify_orders' | 'notify_wh_alerts';
/** The roastery tab each email is about: staff get it only if they have that tab. */
const KIND_SECTION: Record<Kind, string> = { notify_weekly: 'weekly', notify_low_stock: 'stock', notify_orders: 'orders', notify_wh_alerts: '' };
interface To {
  email: string;
  name: string;
}

/**
 * Send one email to one person. Returns false (and logs) instead of throwing, so a Brevo
 * problem never breaks the action that triggered the email.
 */
export async function sendMail(env: Env, to: To, mail: Mail): Promise<boolean> {
  if (!env.BREVO_API_KEY) {
    console.log(`email skipped, no BREVO_API_KEY: "${mail.subject}" to ${to.name}`);
    return false;
  }
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'content-type': 'application/json',
        accept: 'application/json',
        ...(env.BREVO_SANDBOX ? { 'X-Sib-Sandbox': 'drop' } : {}),
      },
      body: JSON.stringify({
        sender: { name: 'HM Operations', email: env.BREVO_SENDER_EMAIL },
        to: [to],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
      }),
    });
    if (!res.ok) console.error(`email failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.ok;
  } catch (e) {
    console.error('email failed', e);
    return false;
  }
}

/** Record a sent email in the activity log. user_id is set when a person's action caused it. */
export async function logEmail(env: Env, departmentId: number | null, userId: number | null, kind: string, sent: To[], subject: string) {
  if (!sent.length) return;
  await env.DB.prepare(
    "INSERT INTO audit_log (user_id, department_id, action, entity, details) VALUES (?, ?, 'email', 'email', ?)",
  )
    .bind(userId, departmentId, JSON.stringify({ kind, subject, to: sent.map((t) => t.name) }))
    .run();
}

/**
 * Send one email to everyone who can see the department and has this email turned on.
 * Returns false only when someone should have got it and nobody did, so the caller can retry later.
 */
async function sendToSubscribers(env: Env, deptId: number, kind: Kind, mail: Mail, userId: number | null = null) {
  const { results } = await env.DB.prepare(
    `SELECT email, name FROM users WHERE active = 1 AND ${kind} = 1 AND (role = 'admin' OR (department_id = ?
       AND (sections IS NULL OR EXISTS (SELECT 1 FROM json_each(users.sections) WHERE value = ?))))`,
  )
    .bind(deptId, KIND_SECTION[kind])
    .all<To>();
  const sent: To[] = [];
  for (const to of results) if (await sendMail(env, to, mail)) sent.push(to);
  await logEmail(env, deptId, userId, kind.replace('notify_', ''), sent, mail.subject);
  return sent.length > 0 || results.length === 0;
}

const roasteryId = async (env: Env) =>
  (await env.DB.prepare("SELECT id FROM departments WHERE slug = 'roastery' AND active = 1").first<{ id: number }>())?.id;

/** Days on hand per stock group from each active item's latest count, like the dashboard. */
async function groupLevels(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT g.id, g.name, g.kind, g.unit, g.monthly_target, COALESCE(SUM(l.quantity), 0) AS qty
     FROM roastery_stock_groups g
     LEFT JOIN roastery_stock_items i ON i.group_id = g.id AND i.active = 1
     LEFT JOIN (
       SELECT item_id, quantity FROM (
         SELECT item_id, quantity, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY date DESC) AS n FROM roastery_stock_levels
       ) WHERE n = 1
     ) l ON l.item_id = i.id
     GROUP BY g.id ORDER BY g.kind, g.sort_order, g.id`,
  ).all<{ id: number; name: string; kind: string; unit: string; monthly_target: number | null; qty: number }>();
  return results.map((g) => ({ ...g, doh: daysOnHand(g.qty, g.monthly_target) }));
}

/** After a stock count: email groups that just fell under 7 days. */
export async function checkLowStock(env: Env, countDate: string, userId: number) {
  // Without a key nothing is sent, so leave the alert state alone for when email is set up.
  if (!env.BREVO_API_KEY) return;
  const deptId = await roasteryId(env);
  if (!deptId) return;
  // Levels come from each item's latest count, so only the latest count date speaks for them.
  const latest = await env.DB.prepare('SELECT MAX(date) AS d FROM roastery_stock_levels').first<{ d: string | null }>();
  if (latest?.d && countDate < latest.d) return;
  const groups = await groupLevels(env);
  const { results } = await env.DB.prepare("SELECT key FROM email_state WHERE key LIKE 'low:%'").all<{ key: string }>();
  const alerted = new Set(results.map((r) => Number(r.key.slice(4))));
  const { newlyLow, recovered } = lowStockChange(groups, alerted, LOW_DAYS);
  if (recovered.length) await env.DB.batch(recovered.map((id) => env.DB.prepare('DELETE FROM email_state WHERE key = ?').bind(`low:${id}`)));
  // Claim each group; a save that runs at the same moment gets nothing, so the alert goes out once.
  const mine: number[] = [];
  for (const id of newlyLow) if (await claim(env, `low:${id}`)) mine.push(id);
  if (!mine.length) return;
  const low: LowGroup[] = groups.filter((g) => mine.includes(g.id)).map((g) => ({ ...g, doh: g.doh! }));
  const ok = await sendToSubscribers(env, deptId, 'notify_low_stock', lowStockEmail({ date: countDate, url: env.APP_URL, groups: low }), userId);
  if (!ok) await release(env, mine.map((id) => `low:${id}`));
}

/** Claim a key in email_state; false if it was already there (already sent). */
const claim = async (env: Env, key: string) =>
  ((await env.DB.prepare('INSERT OR IGNORE INTO email_state (key) VALUES (?)').bind(key).run()).meta.changes ?? 0) > 0;
/** Give keys back when the email did not go out, so the next run tries again. */
const release = async (env: Env, keys: string[]) => {
  if (keys.length) await env.DB.batch(keys.map((k) => env.DB.prepare('DELETE FROM email_state WHERE key = ?').bind(k)));
};

/**
 * Warehouse stock alert after an On Hand upload, to the Warehouse manager (and admins who turned it on).
 * Each report and list goes out once; returns whether an email went out.
 */
export async function warehouseAlert(env: Env, deptId: number, userId: number, date: string, items: WhAlertItem[]) {
  if (!env.BREVO_API_KEY || !items.length) return false;
  const key = await whAlertKey(date, items);
  if (!(await claim(env, key))) return false;
  const ok = await sendToSubscribers(env, deptId, 'notify_wh_alerts', warehouseAlertEmail({ date, url: env.APP_URL, items }), userId);
  if (!ok) await release(env, [key]);
  return ok;
}

/** Day before an order's ETA: one reminder per order per date. */
export async function orderReminders(env: Env, today: string) {
  const deptId = await roasteryId(env);
  if (!deptId) return;
  const eta = addDays(today, 1);
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.description, o.supplier, g.name AS group_name FROM roastery_orders o
     LEFT JOIN roastery_stock_groups g ON g.id = o.group_id
     WHERE o.eta = ? AND o.status IN ('ordered', 'on_the_way') ORDER BY o.id`,
  )
    .bind(eta)
    .all<DueOrder & { id: number }>();
  const due: DueOrder[] = [];
  for (const o of results) if (await claim(env, `eta:${o.id}:${eta}`)) due.push(o);
  if (!due.length) return;
  const keys = (due as (DueOrder & { id: number })[]).map((o) => `eta:${o.id}:${eta}`);
  try {
    if (!(await sendToSubscribers(env, deptId, 'notify_orders', orderReminderEmail({ eta, url: env.APP_URL, orders: due })))) await release(env, keys);
  } catch (e) {
    await release(env, keys);
    throw e;
  }
}

/** On Sunday: the report for the week that ended yesterday (Sunday to Saturday). */
export async function weeklyReport(env: Env, today: string) {
  const deptId = await roasteryId(env);
  if (!deptId || weekStart(today) !== today) return;
  const sunday = addDays(today, -7);
  const end = addDays(sunday, 6);
  const key = `weekly:${sunday}`;
  if (!(await claim(env, key))) return;
  try {
    if (!(await sendToSubscribers(env, deptId, 'notify_weekly', await weeklyMail(env, today, sunday, end)))) await release(env, [key]);
  } catch (e) {
    await release(env, [key]);
    throw e;
  }
}

async function weeklyMail(env: Env, today: string, sunday: string, end: string) {
  const db = env.DB;
  const [out, typed, days, orders] = await db.batch([
    db.prepare(
      `SELECT COALESCE(SUM(p.quantity * COALESCE(pr.kg_per_unit, 0)), 0) / 1000.0 AS tons,
              COUNT(DISTINCT CASE WHEN p.quantity > 0 THEN p.date END) AS production_days
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id WHERE p.date BETWEEN ? AND ?`,
    ).bind(sunday, end),
    db.prepare('SELECT weekly_tons, planned_tons, rejected_batches FROM roastery_weeks WHERE week_start = ?').bind(sunday),
    db.prepare('SELECT COUNT(*) AS n FROM roastery_days WHERE day_off = 1 AND date BETWEEN ? AND ?').bind(sunday, end),
    db.prepare(
      `SELECT description, eta FROM roastery_orders WHERE eta BETWEEN ? AND ? AND status IN ('ordered', 'on_the_way') ORDER BY eta, id`,
    ).bind(today, addDays(today, 6)),
  ]);
  const o = out.results[0] as { tons: number; production_days: number };
  const w = (typed.results[0] ?? {}) as { weekly_tons?: number | null; planned_tons?: number | null; rejected_batches?: number | null };
  const low = (await groupLevels(env)).filter((g) => g.doh != null && g.doh < LOW_DAYS).map((g) => ({ name: g.name, kind: g.kind, doh: g.doh! }));
  return weeklyEmail({
    url: env.APP_URL,
    sunday,
    output_tons: o.tons,
    weekly_tons: w.weekly_tons ?? null,
    planned_tons: w.planned_tons ?? null,
    rejected_batches: w.rejected_batches ?? null,
    production_days: o.production_days,
    days_off: (days.results[0] as { n: number }).n,
    low,
    orders: orders.results as { description: string; eta: string }[],
  });
}

export const TEST_KINDS = ['account', 'weekly', 'low_stock', 'orders'] as const;
export type TestKind = (typeof TEST_KINDS)[number];

/**
 * One email of each kind, built from today's data, for the admin to test with.
 * Nothing is claimed in email_state, so the real alerts still go out.
 * Where there is nothing to report today, it shows the nearest real data or an example.
 */
export async function testMail(env: Env, kind: TestKind, name: string, now: Date): Promise<Mail> {
  const today = riyadhDate(now);
  if (kind === 'account') return testEmail({ name, url: env.APP_URL });
  if (kind === 'weekly') {
    const sunday = addDays(weekStart(today), -7);
    return asTest(await weeklyMail(env, today, sunday, addDays(sunday, 6)));
  }
  if (kind === 'low_stock') {
    const ranked = (await groupLevels(env)).filter((g) => g.doh != null).sort((a, b) => a.doh! - b.doh!);
    const low = ranked.filter((g) => g.doh! < LOW_DAYS);
    const groups: LowGroup[] = (low.length ? low : ranked.slice(0, 3)).map((g) => ({ ...g, doh: g.doh! }));
    if (!groups.length) groups.push({ name: 'Example group', kind: 'Green', qty: 120, unit: 'kg', doh: 4.5 });
    return asTest(lowStockEmail({ date: today, url: env.APP_URL, groups }));
  }
  const { results } = await env.DB.prepare(
    `SELECT o.description, o.supplier, g.name AS group_name FROM roastery_orders o
     LEFT JOIN roastery_stock_groups g ON g.id = o.group_id
     WHERE o.status IN ('ordered', 'on_the_way') ORDER BY o.eta IS NULL, o.eta, o.id LIMIT 3`,
  ).all<DueOrder>();
  const orders = results.length ? results : [{ description: 'Example order', group_name: null, supplier: 'Example supplier' }];
  return asTest(orderReminderEmail({ eta: addDays(today, 1), url: env.APP_URL, orders }));
}

/** Runs every morning at 07:00 Riyadh time. */
export async function daily(env: Env, now: Date) {
  if (!env.BREVO_API_KEY) return console.log('daily emails skipped, no BREVO_API_KEY');
  const today = riyadhDate(now);
  // Each job on its own, so a failure in one does not stop the other.
  for (const job of [orderReminders, weeklyReport]) {
    try {
      await job(env, today);
    } catch (e) {
      console.error(`daily ${job.name} failed`, e);
    }
  }
}
