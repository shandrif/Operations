// Email content and the small rules around alerts. Pure functions only, so they can be tested.
import { addDays, utilisation, weekNumber } from './roastery-calc';

export interface Mail {
  subject: string;
  html: string;
  text: string;
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const num = (n: number, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
const date = (ymd: string) => `${day(ymd)} ${ymd.slice(0, 4)}`;

/** Today's date (YYYY-MM-DD) in Riyadh, UTC+3 with no daylight saving. */
export const riyadhDate = (now: Date) => new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);

/**
 * Which groups need a low-stock email: under the line now and not already alerted.
 * Groups that are back at or above the line (or have no target) are cleared, so a later drop alerts again.
 */
export function lowStockChange(groups: { id: number; doh: number | null }[], alerted: Set<number>, low: number) {
  const isLow = (g: { doh: number | null }) => g.doh != null && g.doh < low;
  return {
    newlyLow: groups.filter((g) => isLow(g) && !alerted.has(g.id)).map((g) => g.id),
    recovered: groups.filter((g) => !isLow(g) && alerted.has(g.id)).map((g) => g.id),
  };
}

// ---------- layout ----------

/** One white card on HM beige, an ink button, and a footer saying how to turn emails off. */
function layout(o: { title: string; body: string; button?: { label: string; href: string }; url: string; optional: boolean }) {
  const button = o.button
    ? `<p style="margin:24px 0 0"><a href="${esc(o.button.href)}" style="display:inline-block;background:#1d1b17;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">${esc(o.button.label)}</a></p>`
    : '';
  const footer = o.optional
    ? `You get this because it is turned on in your account. Turn it off under Email notifications at <a href="${esc(o.url)}/account" style="color:#237563">${esc(o.url.replace(/^https?:\/\//, ''))}/account</a>.`
    : 'Sent by HM Operations, Half Million Coffee.';
  return `<!DOCTYPE html><html><body style="margin:0;background:#f5ede3;font-family:'Frutiger LT Arabic',Figtree,Arial,sans-serif;color:#1d1b17">
<div style="max-width:560px;margin:0 auto;padding:32px 16px">
<p style="margin:0 0 16px;font-size:20px;font-weight:600"><span style="color:#237563">½</span>M <span style="font-size:14px;font-weight:400;color:#6b655c">Operations</span></p>
<div style="background:#ffffff;border-radius:18px;padding:28px">
<h1 style="margin:0 0 16px;font-size:20px">${esc(o.title)}</h1>
${o.body}${button}
</div>
<p style="margin:16px 4px 0;font-size:12px;color:#6b655c">${footer}</p>
</div></body></html>`;
}

const p = (html: string) => `<p style="margin:0 0 12px;line-height:1.5">${html}</p>`;
const list = (items: string[]) =>
  `<ul style="margin:0 0 12px;padding-left:20px;line-height:1.6">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

// ---------- account emails (always sent) ----------

export function welcomeEmail(o: { name: string; email: string; password: string; url: string; department: string | null }): Mail {
  const where = o.department ? ` for the ${o.department} department` : '';
  return {
    subject: 'Your HM Operations account',
    html: layout({
      title: `Hello ${o.name}`,
      body:
        p(`An account was made for you on HM Operations${esc(where)}. Sign in with:`) +
        list([`Email: <strong>${esc(o.email)}</strong>`, `Temporary password: <strong style="font-family:monospace">${esc(o.password)}</strong>`]) +
        p('You will choose your own password the first time you sign in.'),
      button: { label: 'Sign in', href: o.url },
      url: o.url,
      optional: false,
    }),
    text: `Hello ${o.name}

An account was made for you on HM Operations${where}. Sign in at ${o.url} with:

Email: ${o.email}
Temporary password: ${o.password}

You will choose your own password the first time you sign in.`,
  };
}

export function resetEmail(o: { name: string; email: string; password: string; url: string }): Mail {
  return {
    subject: 'Your HM Operations password was reset',
    html: layout({
      title: `Hello ${o.name}`,
      body:
        p('The admin reset your HM Operations password. Sign in with:') +
        list([`Email: <strong>${esc(o.email)}</strong>`, `Temporary password: <strong style="font-family:monospace">${esc(o.password)}</strong>`]) +
        p('You will choose a new password when you sign in. If you did not ask for this, tell the admin.'),
      button: { label: 'Sign in', href: o.url },
      url: o.url,
      optional: false,
    }),
    text: `Hello ${o.name}

The admin reset your HM Operations password. Sign in at ${o.url} with:

Email: ${o.email}
Temporary password: ${o.password}

You will choose a new password when you sign in. If you did not ask for this, tell the admin.`,
  };
}

// ---------- roastery alerts (each user can turn these off) ----------

export interface LowGroup {
  name: string;
  kind: string;
  qty: number;
  unit: string;
  doh: number;
}

export function lowStockEmail(o: { date: string; url: string; groups: LowGroup[] }): Mail {
  const line = (g: LowGroup) => `${g.name} (${g.kind}): ${num(g.qty)} ${g.unit}, ${num(g.doh, 1)} days`;
  const subject = o.groups.length === 1 ? `Low stock: ${o.groups[0].name}` : `Low stock: ${o.groups.length} groups under 7 days`;
  return {
    subject,
    html: layout({
      title: 'Stock under 7 days on hand',
      body:
        p(`After the stock count on ${esc(date(o.date))}, ${o.groups.length === 1 ? 'this group is' : 'these groups are'} under 7 days on hand:`) +
        list(o.groups.map((g) => esc(line(g)))),
      button: { label: 'Open stock on hand', href: `${o.url}/d/roastery/stock` },
      url: o.url,
      optional: true,
    }),
    text: `After the stock count on ${date(o.date)}, ${o.groups.length === 1 ? 'this group is' : 'these groups are'} under 7 days on hand:

${o.groups.map((g) => `- ${line(g)}`).join('\n')}

Stock on hand: ${o.url}/d/roastery/stock`,
  };
}

export interface WhAlertLine {
  code: string;
  name: string;
  unit: string;
  stock: number;
  cover: number | null;
  min: number | null;
  near: boolean;
  priority: string;
  status: string;
}

export function warehouseAlertEmail(o: { date: string; url: string; items: WhAlertLine[] }): Mail {
  // High priority (P1) first, whatever their status; then the other items near stockout.
  const high = o.items.filter((i) => i.priority === 'P1');
  const near = o.items.filter((i) => i.priority !== 'P1' && i.near);
  const cover = (i: WhAlertLine) => (i.cover == null ? '' : `, cover ${num(i.cover, 1)} days${i.min == null ? '' : ` (minimum ${num(i.min)})`}`);
  const line = (i: WhAlertLine) => `${i.name} (${i.code}): ${i.status}, ${num(i.stock)} ${i.unit}${cover(i)}`;
  const parts = [high.length ? `${high.length} high priority` : '', near.length ? `${near.length} near stockout` : ''].filter(Boolean);
  const href = `${o.url}/d/inventory`;
  const intro = `After the On Hand report of ${date(o.date)}:`;
  const sections = [
    { title: 'High priority', items: high },
    { title: 'Near stockout', items: near },
  ].filter((x) => x.items.length);
  return {
    subject: `Warehouse: ${parts.join(', ')}`,
    html: layout({
      title: 'Warehouse stock alert',
      body: p(esc(intro)) + sections.map((x) => p(`<strong>${x.title}</strong>`) + list(x.items.map((i) => esc(line(i))))).join(''),
      button: { label: 'Open Warehouse', href },
      url: o.url,
      optional: true,
    }),
    text: [intro, ...sections.map((x) => `\n${x.title}\n${x.items.map((i) => `- ${line(i)}`).join('\n')}`), `\nWarehouse: ${href}`].join('\n'),
  };
}

export interface DueOrder {
  description: string;
  group_name: string | null;
  supplier: string;
}

export function orderReminderEmail(o: { eta: string; url: string; orders: DueOrder[] }): Mail {
  const detail = (x: DueOrder) => [x.group_name, x.supplier].filter(Boolean).join(' · ');
  const line = (x: DueOrder) => (detail(x) ? `${x.description} (${detail(x)})` : x.description);
  const subject = o.orders.length === 1 ? `Arriving tomorrow: ${o.orders[0].description}` : `${o.orders.length} green bean orders arriving tomorrow`;
  return {
    subject,
    html: layout({
      title: `Arriving tomorrow, ${date(o.eta)}`,
      body: p('These green bean orders are due tomorrow:') + list(o.orders.map((x) => esc(line(x)))),
      button: { label: 'Open green bean orders', href: `${o.url}/d/roastery/orders` },
      url: o.url,
      optional: true,
    }),
    text: `These green bean orders are due tomorrow, ${date(o.eta)}:

${o.orders.map((x) => `- ${line(x)}`).join('\n')}

Green bean orders: ${o.url}/d/roastery/orders`,
  };
}

export interface WeekSummary {
  url: string;
  sunday: string;
  output_tons: number;
  weekly_tons: number | null;
  planned_tons: number | null;
  rejected_batches: number | null;
  production_days: number;
  days_off: number;
  low: { name: string; kind: string; doh: number }[];
  orders: { description: string; eta: string }[];
}

export function weeklyEmail(o: WeekSummary): Mail {
  const { year, week } = weekNumber(o.sunday);
  const title = `Roastery Week ${week} ${year} (${day(o.sunday)} - ${day(addDays(o.sunday, 6))})`;
  const t = (v: number | null) => (v == null ? '—' : `${num(v, 1)} t`);
  const u = utilisation(o.weekly_tons, o.planned_tons);
  const figures = [
    `Output from daily production: ${t(o.output_tons)}`,
    `Weekly tons, as reported: ${t(o.weekly_tons)}`,
    `Planned: ${t(o.planned_tons)}`,
    `Utilisation: ${u == null ? '—' : `${num(u)}%`}`,
    `Rejected batches: ${o.rejected_batches ?? '—'}`,
    `Production days: ${o.production_days}, days off: ${o.days_off}`,
  ];
  const low = o.low.map((g) => `${g.name} (${g.kind}): ${num(g.doh, 1)} days`);
  const orders = o.orders.map((x) => `${x.description}, ${date(x.eta)}`);
  const lowText = low.length ? low : ['Every stock group is at 7 days or more'];
  const orderText = orders.length ? orders : ['No green bean orders due this week'];
  return {
    subject: title,
    html: layout({
      title,
      body:
        list(figures.map(esc)) +
        `<h2 style="margin:20px 0 8px;font-size:16px">Under 7 days on hand now</h2>` +
        list(lowText.map(esc)) +
        `<h2 style="margin:20px 0 8px;font-size:16px">Orders due this week</h2>` +
        list(orderText.map(esc)) +
        p('Open the weekly report to download the full week as Excel.'),
      button: { label: 'Open the weekly report', href: `${o.url}/d/roastery/weekly` },
      url: o.url,
      optional: true,
    }),
    text: `${title}

${figures.join('\n')}

Under 7 days on hand now:
${lowText.map((l) => `- ${l}`).join('\n')}

Orders due this week:
${orderText.map((l) => `- ${l}`).join('\n')}

Download the full week as Excel from the weekly report: ${o.url}/d/roastery/weekly`,
  };
}

// ---------- test emails (sent by the admin from the Users page) ----------

export function testEmail(o: { name: string; url: string }): Mail {
  return {
    subject: 'Test: HM Operations email is working',
    html: layout({
      title: `Hello ${o.name}`,
      body: p('This is a test from HM Operations. If you can read it, email is working.'),
      button: { label: 'Open HM Operations', href: o.url },
      url: o.url,
      optional: false,
    }),
    text: `Hello ${o.name}

This is a test from HM Operations. If you can read it, email is working.

${o.url}`,
  };
}

const TEST_NOTE = 'This is a test sent by the admin, with today’s data. Nothing has changed.';

/** Mark a real email as a test: in the subject and as a line at the top. */
export function asTest(m: Mail): Mail {
  return {
    subject: `Test: ${m.subject}`,
    html: m.html.replace(
      '<div style="background:#ffffff',
      `<p style="margin:0 0 12px;padding:10px 14px;border-radius:10px;background:#fbf6ef;font-size:13px;color:#6b655c">${esc(TEST_NOTE)}</p><div style="background:#ffffff`,
    ),
    text: `${TEST_NOTE}\n\n${m.text}`,
  };
}
