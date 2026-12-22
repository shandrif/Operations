// Email content and the small rules around alerts. Pure functions only, so they can be tested.
import { LOW_DAYS, weekNumber } from './roastery-calc';
import type { Overview, Tone } from './week-overview';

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

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayName = (ymd: string) => `${DAY_NAMES[new Date(`${ymd}T00:00:00Z`).getUTCDay()]} ${Number(ymd.slice(8, 10))}`;
const more = (pct: number, what: string) => `${num(Math.abs(Math.round(pct)))}% ${pct >= 0 ? 'more' : 'less'} than ${what}`;
const DOT: Record<Tone, string> = { bad: '#c2564a', neutral: '#8a8479', good: '#2b8a74' };

/** The weekly roastery report: the answer in the subject, the verdict, four figures, the days, then what needs attention. */
export function weeklyEmail(o: Overview, url: string): Mail {
  const { year, week } = weekNumber(o.week);
  const sameMonth = o.week.slice(0, 7) === o.end.slice(0, 7);
  const span = `${sameMonth ? Number(o.week.slice(8, 10)) : day(o.week)} – ${day(o.end)} ${o.end.slice(0, 4)}`;
  const heading = `Week ${week}, ${span}`;
  const g = o.green.tons;
  const subject = g == null
    ? `Roastery week ${week}: no roasting recorded`
    : `Roastery week ${week}: ${num(g, 1)} t roasted${o.attainment != null ? `, ${num(Math.round(o.attainment))}% of plan` : ''}`;
  const href = `${url}/d/roastery/weekly?week=${o.week}`;

  const kpis = [
    { label: 'Green roasted', value: g == null ? '—' : `${num(g, 1)} t`, detail: o.attainment != null ? `${num(Math.round(o.attainment))}% of the ${num(o.plan!, 1)} t plan` : o.plan == null ? 'no plan entered' : '' },
    { label: 'Roasted out', value: o.roasted == null ? '—' : `${num(o.roasted, 1)} t`, detail: o.loss == null ? '' : `${num(o.loss, 1)}% roast loss` },
    { label: 'Batches', value: num(o.batches), detail: o.rejectedKg > 0 ? `${num(o.rejectedKg)} kg rejected` : 'none rejected' },
    { label: 'Packed output', value: `${num(o.output.tons, 1)} t`, detail: o.output.prev ? more(((o.output.tons - o.output.prev) / o.output.prev) * 100, 'last week') : '' },
  ];
  const max = Math.max(1, ...o.days.map((d) => d.green));
  const shade = (v: number) => (v <= 0 ? '#f5ede3' : v / max > 0.75 ? '#84c6b2' : v / max > 0.4 ? '#c4e3d8' : '#e4f1ec');
  const dayText = (d: Overview['days'][number]) => (d.off ? 'day off' : d.green > 0 ? `${num(d.green / 1000, 1)} t` : '—');
  const groups: { title: string; tone: Tone }[] = [
    { title: 'Needs attention', tone: 'bad' },
    { title: 'Worth knowing', tone: 'neutral' },
    { title: 'Went well', tone: 'good' },
  ];
  const sections = groups.map((x) => ({ ...x, items: o.insights.filter((i) => i.tone === x.tone).map((i) => i.text) })).filter((x) => x.items.length);
  const blends = o.blends.slice(0, 5);
  const stock = o.stock.filter((s) => s.doh != null).slice(0, 5);

  const cell = 'padding:14px 16px;background:#faf6f0;border-radius:12px;vertical-align:top';
  const kpiHtml = `<table role="presentation" width="100%" cellspacing="8" cellpadding="0" style="margin:4px 0;border-collapse:separate">${[0, 2]
    .map((r) => `<tr>${kpis.slice(r, r + 2).map((k) => `<td width="50%" style="${cell}"><div style="font-size:13px;color:#6b655c">${esc(k.label)}</div><div style="font-size:26px;font-weight:600;margin-top:4px">${esc(k.value)}</div><div style="font-size:13px;color:#6b655c;margin-top:4px">${esc(k.detail)}</div></td>`).join('')}</tr>`)
    .join('')}</table>`;
  const daysHtml = `<table role="presentation" width="100%" cellspacing="4" cellpadding="0" style="margin:8px 0;border-collapse:separate"><tr>${o.days
    .map((d) => `<td style="background:${shade(d.green)};border-radius:8px;padding:8px 4px;text-align:center"><div style="font-size:12px;color:#6b655c">${esc(dayName(d.date))}</div><div style="font-size:14px;font-weight:600;margin-top:2px">${esc(d.off ? 'Off' : d.green > 0 ? num(d.green / 1000, 1) : '—')}</div></td>`)
    .join('')}</tr></table><p style="margin:0 0 16px;font-size:12px;color:#6b655c">Green coffee roasted per day, in tons, from the batch sheet</p>`;
  const h2 = (t: string) => `<h2 style="margin:24px 0 8px;font-size:16px">${esc(t)}</h2>`;
  const dotList = (tone: Tone, items: string[]) =>
    `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 8px">${items
      .map((t) => `<tr><td style="vertical-align:top;padding:7px 10px 0 0"><div style="width:8px;height:8px;border-radius:4px;background:${DOT[tone]}"></div></td><td style="padding:2px 0;line-height:1.5">${esc(t)}</td></tr>`)
      .join('')}</table>`;
  const barRows = (rows: { label: string; value: string; frac: number; color: string }[]) =>
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows
      .map((r) => `<tr><td style="padding:5px 12px 5px 0;font-size:14px">${esc(r.label)}</td><td width="35%" style="padding:5px 0;width:35%"><div style="background:#efe8de;border-radius:3px;height:6px"><div style="background:${r.color};border-radius:3px;height:6px;width:${Math.max(2, Math.round(r.frac * 100))}%"></div></div></td><td style="padding:5px 0 5px 12px;font-size:14px;text-align:right;white-space:nowrap">${esc(r.value)}</td></tr>`)
      .join('')}</table>`;
  const stockMax = Math.max(30, ...stock.map((s) => s.doh!));

  const html = layout({
    title: heading,
    body:
      `<p style="margin:0 0 12px;font-size:17px;line-height:1.5">${esc(o.verdict)}</p>` +
      kpiHtml +
      daysHtml +
      sections.map((x) => h2(x.title) + dotList(x.tone, x.items)).join('') +
      (blends.length ? h2('Blend mix') + barRows(blends.map((b) => ({ label: b.label, value: `${num(b.batches)} · ${num(Math.round(b.share * 100))}%`, frac: b.share, color: '#2b8a74' }))) : '') +
      (stock.length ? h2('Days on hand, lowest first') + barRows(stock.map((s) => ({ label: `${s.name} (${s.kind})`, value: `${num(s.doh!, 1)} d`, frac: s.doh! / stockMax, color: s.doh! < LOW_DAYS ? '#c2564a' : '#d4b38b' }))) : ''),
    button: { label: 'Open the weekly report', href },
    url,
    optional: true,
  });

  const text = [
    heading,
    '',
    o.verdict,
    '',
    ...kpis.map((k) => `${k.label}: ${k.value}${k.value !== '—' && k.detail ? `, ${k.detail}` : ''}`),
    '',
    ...o.days.map((d) => `${dayName(d.date)}: ${dayText(d)}`),
    ...sections.map((x) => `\n${x.title}\n${x.items.map((i) => `- ${i}`).join('\n')}`),
    ...(blends.length ? ['', 'Blend mix', ...blends.map((b) => `- ${b.label}: ${num(b.batches)} batches (${num(Math.round(b.share * 100))}%)`)] : []),
    ...(stock.length ? ['', 'Days on hand, lowest first', ...stock.map((s) => `- ${s.name} (${s.kind}): ${num(s.doh!, 1)} days`)] : []),
    '',
    `Weekly report: ${href}`,
  ].join('\n');
  return { subject, html, text };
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
