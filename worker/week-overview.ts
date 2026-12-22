// The weekly report as leadership reads it: green coffee roasted against plan, what came out of the roaster, the mix,
// stock cover, B2B progress, samples and orders, a one-line verdict and what needs attention first.
// The roasting figures come from the month's batch sheet (PRODUCTION UPDATES); weekly tons typed in win when present.
import { addDays, daysOnHand, LOW_DAYS, shortName, weekStart } from './roastery-calc';
import { sheetDayFigures, type DayFigures } from './roast-sheet';
import type { SheetData } from './sheet';

const TREND_WEEKS = 12;

export interface OverviewInput {
  week: string;
  today: string;
  /** Typed figures and packed output per week, the 12 weeks up to this one and the week before them. */
  weeks: { week_start: string; weekly_tons: number | null; planned_tons: number | null; rejected_batches: number | null; output_tons: number }[];
  days: DayFigures[];
  dayOff: string[];
  products: { name: string; tons: number; prev: number }[];
  stock: { name: string; kind: string; unit: string; qty: number; doh: number | null }[];
  orders: { description: string; supplier: string; eta: string; status: string }[];
  samples: { result: string }[];
  b2b: { month: string; elapsed: number; items: { name: string; required: number; completed: number }[] } | null;
}

export type Tone = 'good' | 'bad' | 'neutral';

export interface Overview {
  week: string;
  end: string;
  inProgress: boolean;
  green: { tons: number | null; source: 'typed' | 'sheet' | null; sheet: number | null };
  plan: number | null;
  attainment: number | null;
  prevGreen: number | null;
  change: number | null;
  avg8: number | null;
  roasted: number | null;
  loss: number | null;
  batches: number;
  rejectedKg: number;
  rejectedBatches: number | null;
  output: { tons: number; prev: number | null };
  trend: { week: string; green: number | null; plan: number | null }[];
  days: { date: string; green: number; roasted: number; off: boolean }[];
  blends: { label: string; batches: number; share: number }[];
  products: { name: string; tons: number; prev: number }[];
  stock: OverviewInput['stock'];
  b2b: { month: string; pct: number; elapsed: number; items: { name: string; required: number; completed: number }[] } | null;
  samples: { received: number; approved: number; notApproved: number; pending: number };
  orders: OverviewInput['orders'];
  verdict: string;
  insights: { tone: Tone; text: string }[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const t1 = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const r2 = (n: number) => Math.round(n * 100) / 100;
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)}`;
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

export function buildOverview(i: OverviewInput): Overview {
  const end = addDays(i.week, 6);
  const inProgress = i.today >= i.week && i.today <= end;

  // Batch sheet totals per week (kg).
  const sheetWeek = new Map<string, { green: number; roasted: number }>();
  for (const d of i.days) {
    const w = sheetWeek.get(weekStart(d.date)) ?? { green: 0, roasted: 0 };
    w.green += d.green;
    w.roasted += d.roasted;
    sheetWeek.set(weekStart(d.date), w);
  }
  const sheetTons = (w: string) => {
    const s = sheetWeek.get(w);
    return s && s.green > 0 ? r2(s.green / 1000) : null;
  };
  const typed = new Map(i.weeks.map((w) => [w.week_start, w]));
  const greenOf = (w: string) => typed.get(w)?.weekly_tons ?? sheetTons(w);

  const thisWeek = typed.get(i.week);
  const sheet = sheetTons(i.week);
  const green = thisWeek?.weekly_tons != null
    ? { tons: thisWeek.weekly_tons, source: 'typed' as const, sheet }
    : { tons: sheet, source: sheet == null ? null : ('sheet' as const), sheet };
  const plan = thisWeek?.planned_tons ?? null;
  const attainment = green.tons != null && plan ? (green.tons / plan) * 100 : null;
  const prevGreen = greenOf(addDays(i.week, -7));
  const change = green.tons != null && prevGreen ? ((green.tons - prevGreen) / prevGreen) * 100 : null;
  const before = Array.from({ length: 8 }, (_, k) => greenOf(addDays(i.week, -7 * (k + 1)))).filter((v): v is number => v != null);
  const avg8 = before.length ? sum(before, (v) => v) / before.length : null;

  const weekDays = Array.from({ length: 7 }, (_, k) => addDays(i.week, k));
  const inWeek = i.days.filter((d) => d.date >= i.week && d.date <= end);
  const sw = sheetWeek.get(i.week);
  const roasted = sw && sw.roasted > 0 ? sw.roasted / 1000 : null;
  const loss = sw && sw.green > 0 && sw.roasted > 0 ? (1 - sw.roasted / sw.green) * 100 : null;

  const blendTotals = new Map<string, number>();
  for (const d of inWeek) for (const [k, n] of Object.entries(d.batches)) blendTotals.set(k, (blendTotals.get(k) ?? 0) + n);
  const batches = sum([...blendTotals.values()], (n) => n);
  const blends = [...blendTotals].map(([label, n]) => ({ label, batches: n, share: batches ? n / batches : 0 })).sort((a, b) => b.batches - a.batches);
  const rejectedKg = sum(inWeek, (d) => d.rejected);

  const trend = Array.from({ length: TREND_WEEKS }, (_, k) => {
    const w = addDays(i.week, -7 * (TREND_WEEKS - 1 - k));
    return { week: w, green: greenOf(w), plan: typed.get(w)?.planned_tons ?? null };
  });

  const items = i.b2b?.items ?? [];
  const req = sum(items, (x) => x.required);
  const b2b = i.b2b && req ? { month: i.b2b.month, pct: (sum(items, (x) => Math.min(x.completed, x.required)) / req) * 100, elapsed: i.b2b.elapsed, items } : null;

  const samples = {
    received: i.samples.length,
    approved: i.samples.filter((s) => s.result === 'approved').length,
    notApproved: i.samples.filter((s) => s.result === 'not_approved').length,
    pending: i.samples.filter((s) => s.result !== 'approved' && s.result !== 'not_approved').length,
  };

  // ---- verdict
  let verdict = 'No roasting recorded for this week yet.';
  if (green.tons != null) {
    verdict = `${t1(green.tons)} t of green coffee roasted${inProgress ? ' so far' : ''}`;
    if (attainment != null) verdict += `, ${Math.round(attainment)}% of the ${t1(plan!)} t plan`;
    if (change != null) verdict += `${attainment != null ? ' and' : ','} ${Math.abs(Math.round(change))}% ${change >= 0 ? 'more' : 'less'} than last week`;
    verdict += '.';
  }

  // ---- insights: what needs attention first, then what to know, then what went well
  const bad: string[] = [];
  const neutral: string[] = [];
  const good: string[] = [];
  const low = i.stock.filter((s) => s.doh != null && s.doh < LOW_DAYS).sort((a, b) => a.doh! - b.doh!);
  for (const s of low.slice(0, 3)) bad.push(`${s.name} (${s.kind}) ${s.doh! > 0 ? `is down to ${t1(s.doh!)} days on hand` : 'is out of stock'}`);
  if (low.length > 3) bad.push(`${low.length - 3} more stock groups under ${LOW_DAYS} days`);
  if (rejectedKg > 0) bad.push(`${t1(rejectedKg)} kg of green coffee rejected`);
  if (thisWeek?.rejected_batches) bad.push(`${thisWeek.rejected_batches} rejected batches`);
  if (green.source === 'typed' && sheet != null && Math.abs(green.tons! - sheet) / sheet > 0.03)
    bad.push(`Weekly tons typed as ${t1(green.tons!)} t, but the batch sheet adds up to ${t1(sheet)} t`);
  if (!inProgress && attainment != null && attainment < 95) bad.push(`${t1(plan! - green.tons!)} t short of the plan`);
  if (b2b) {
    const notStarted = items.filter((x) => x.required > 0 && x.completed <= 0).map((x) => x.name);
    const text = `B2B ${MONTHS[Number(b2b.month.slice(5, 7)) - 1]}: ${Math.round(b2b.pct)}% delivered with ${Math.round(b2b.elapsed * 100)}% of the month gone${notStarted.length ? `. Not started: ${notStarted.slice(0, 3).join(', ')}${notStarted.length > 3 ? ` and ${notStarted.length - 3} more` : ''}` : ''}`;
    (b2b.pct < b2b.elapsed * 100 - 5 ? bad : notStarted.length ? neutral : good).push(text);
  }
  if (green.source === 'sheet') neutral.push(`Weekly tons are not entered yet; the batch sheet shows ${t1(green.tons!)} t`);
  if (!plan && !inProgress) neutral.push('No plan entered for this week');
  if (i.orders.length) neutral.push(`Due in the next 7 days: ${i.orders.map((o) => `${o.description}, ${dayMonth(o.eta)}`).join('; ')}`);
  if (samples.received)
    neutral.push(`${samples.received} green bean sample${samples.received === 1 ? '' : 's'} received: ${samples.approved} approved, ${samples.notApproved} not approved, ${samples.pending} pending`);
  const earlier = trend.slice(0, -1).map((x) => x.green).filter((v): v is number => v != null);
  if (green.tons != null && earlier.length >= 4 && green.tons > Math.max(...earlier)) good.push(`Highest weekly roast in ${TREND_WEEKS} weeks`);
  if (!inProgress && green.tons != null && earlier.length >= 4 && green.tons < Math.min(...earlier)) bad.push(`Lowest weekly roast in ${TREND_WEEKS} weeks`);

  return {
    week: i.week,
    end,
    inProgress,
    green,
    plan,
    attainment,
    prevGreen,
    change,
    avg8,
    roasted,
    loss,
    batches,
    rejectedKg,
    rejectedBatches: thisWeek?.rejected_batches ?? null,
    output: { tons: thisWeek?.output_tons ?? 0, prev: typed.get(addDays(i.week, -7))?.output_tons ?? null },
    trend,
    days: weekDays.map((date) => {
      const d = inWeek.find((x) => x.date === date);
      return { date, green: d?.green ?? 0, roasted: d?.roasted ?? 0, off: i.dayOff.includes(date) };
    }),
    blends,
    products: [...i.products].sort((a, b) => b.tons - a.tons),
    stock: [...i.stock].sort((a, b) => (a.doh ?? Infinity) - (b.doh ?? Infinity)),
    b2b,
    samples,
    orders: i.orders,
    verdict,
    insights: [...bad.map((text) => ({ tone: 'bad' as const, text })), ...neutral.map((text) => ({ tone: 'neutral' as const, text })), ...good.map((text) => ({ tone: 'good' as const, text }))],
  };
}

/** Everything the overview needs for one week, from the database. */
export async function loadOverview(db: D1Database, week: string, today: string): Promise<Overview> {
  const end = addDays(week, 6);
  const from = addDays(week, -7 * TREND_WEEKS);
  const months = new Set<string>();
  for (let d = from; d <= end; d = addDays(d, 1)) months.add(d.slice(0, 7));
  const monthOf = end.slice(0, 7);
  // Orders: due in the week after this one, or in the next 7 days while the week is still running.
  const ordersFrom = today >= week && today <= end ? today : addDays(end, 1);
  const latest = (cmp: string) =>
    `SELECT item_id, quantity FROM (SELECT item_id, quantity, ROW_NUMBER() OVER (PARTITION BY item_id ORDER BY date DESC) AS n
       FROM roastery_stock_levels WHERE date ${cmp} ?) WHERE n = 1`;
  const [typed, output, sheets, off, prod, stock, orders, samples, b2b] = await db.batch([
    db.prepare('SELECT week_start, weekly_tons, planned_tons, rejected_batches FROM roastery_weeks WHERE week_start BETWEEN ? AND ?').bind(from, week),
    db.prepare(
      `SELECT date(p.date, '-' || strftime('%w', p.date) || ' days') AS week_start, SUM(p.quantity * COALESCE(pr.kg_per_unit, 0)) / 1000.0 AS tons
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id WHERE p.date BETWEEN ? AND ? GROUP BY 1`,
    ).bind(addDays(week, -7), end),
    db.prepare(`SELECT month, data FROM roastery_roast_sheets WHERE month IN (${[...months].map(() => '?').join(',')})`).bind(...months),
    db.prepare('SELECT date FROM roastery_days WHERE day_off = 1 AND date BETWEEN ? AND ?').bind(week, end),
    db.prepare(
      `SELECT pr.name, SUM(CASE WHEN p.date >= ? THEN p.quantity * COALESCE(pr.kg_per_unit, 0) ELSE 0 END) / 1000.0 AS tons,
              SUM(CASE WHEN p.date < ? THEN p.quantity * COALESCE(pr.kg_per_unit, 0) ELSE 0 END) / 1000.0 AS prev
       FROM roastery_production p JOIN roastery_products pr ON pr.id = p.product_id
       WHERE p.date BETWEEN ? AND ? GROUP BY pr.id HAVING tons > 0 OR prev > 0`,
    ).bind(week, week, addDays(week, -7), end),
    db.prepare(
      `SELECT g.name, g.kind, g.unit, g.monthly_target, COALESCE(SUM(l.quantity), 0) AS qty, COUNT(l.item_id) AS counted
       FROM roastery_stock_groups g
       LEFT JOIN roastery_stock_items i ON i.group_id = g.id AND i.active = 1
       LEFT JOIN (${latest('<=')}) l ON l.item_id = i.id
       GROUP BY g.id ORDER BY g.kind, g.sort_order, g.id`,
    ).bind(end),
    db.prepare(
      `SELECT description, supplier, eta, status FROM roastery_orders WHERE eta BETWEEN ? AND ? AND status IN ('ordered', 'on_the_way') ORDER BY eta, id`,
    ).bind(ordersFrom, addDays(ordersFrom, 6)),
    db.prepare('SELECT result FROM roastery_green_samples WHERE received_date BETWEEN ? AND ?').bind(week, end),
    db.prepare(
      `SELECT pr.name, b.required, b.completed FROM roastery_b2b b JOIN roastery_products pr ON pr.id = b.product_id
       WHERE b.month = ? ORDER BY pr.sort_order, pr.id`,
    ).bind(monthOf),
  ]);
  const outBy = new Map((output.results as { week_start: string; tons: number }[]).map((o) => [o.week_start, o.tons]));
  const typedBy = new Map((typed.results as any[]).map((t) => [t.week_start, t]));
  const weeks: OverviewInput['weeks'] = [];
  for (let w = from; w <= week; w = addDays(w, 7)) {
    const t = typedBy.get(w);
    weeks.push({ week_start: w, weekly_tons: t?.weekly_tons ?? null, planned_tons: t?.planned_tons ?? null, rejected_batches: t?.rejected_batches ?? null, output_tons: outBy.get(w) ?? 0 });
  }
  const days = (sheets.results as { month: string; data: string }[])
    .flatMap((s) => sheetDayFigures(JSON.parse(s.data) as SheetData))
    .filter((d) => d.date >= from && d.date <= end);
  // B2B is judged against how much of the month has gone: up to today in the running month, else to the week's end.
  const ref = today < end ? today : end;
  const dim = new Date(Date.UTC(Number(monthOf.slice(0, 4)), Number(monthOf.slice(5, 7)), 0)).getUTCDate();
  const elapsed = ref.slice(0, 7) === monthOf ? Number(ref.slice(8, 10)) / dim : 1;
  const b2bItems = (b2b.results as { name: string; required: number; completed: number }[]).map((x) => ({ ...x, name: shortName(x.name) }));
  return buildOverview({
    week,
    today,
    weeks,
    days,
    dayOff: (off.results as { date: string }[]).map((d) => d.date),
    products: (prod.results as { name: string; tons: number; prev: number }[]).map((p) => ({ name: shortName(p.name), tons: r2(p.tons), prev: r2(p.prev) })),
    stock: (stock.results as any[])
      .filter((g) => g.counted > 0)
      .map((g) => ({ name: g.name, kind: g.kind, unit: g.unit, qty: g.qty, doh: daysOnHand(g.qty, g.monthly_target) })),
    orders: orders.results as OverviewInput['orders'],
    samples: samples.results as { result: string }[],
    b2b: b2bItems.length ? { month: monthOf, elapsed, items: b2bItems } : null,
  });
}
