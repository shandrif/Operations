// The AI assistant (Admin only for now): answers questions about every department from the live data, using
// Cloudflare Workers AI. The model gets read-only tools (a SELECT on the database, a week's overview), the page the
// person is looking at, and a Warehouse snapshot sent by the browser (its figures are worked out there).
// Every question is logged in assistant_log; the whole app allows DAILY_LIMIT questions a day to stay in the free tier.
import { Hono } from 'hono';
import { body, fail, type AppEnv } from './lib';
import { riyadhDate } from './emails';
import { addDays, weekStart } from './roastery-calc';
import { loadOverview } from './week-overview';

export const DAILY_LIMIT = 30;
export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const MAX_ROUNDS = 5;
const MAX_ROWS = 60;

// ---------- read-only SQL ----------
const PRIVATE = /\b(users|email_state|inv_docs|roastery_roast_sheets|assistant_log|sqlite_\w*|d1_\w*|_cf_\w*)\b/i;
const WRITES = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|reindex|analyze|begin|commit|rollback|savepoint|release|returning)\b|\breplace\s+into\b/i;

/** One SELECT (or WITH … SELECT), wrapped so it returns at most MAX_ROWS rows. Throws a message the model can act on. */
export function readOnlySql(sql: string): string {
  let s = String(sql ?? '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').trim().replace(/;\s*$/, '').trim();
  if (!/^(select|with)\b/i.test(s) || s.includes(';') || WRITES.test(s)) throw new Error('Only one read-only SELECT statement is allowed.');
  if (PRIVATE.test(s)) throw new Error('That table is not available to the assistant.');
  return `SELECT * FROM (${s}) LIMIT ${MAX_ROWS}`;
}

/** The tables the model may read, one line each: name(column TYPE, ...). */
export function schemaText(rows: { name: string; sql: string }[]): string {
  return rows
    .filter((t) => !PRIVATE.test(t.name))
    .map((t) => {
      const inner = t.sql.slice(t.sql.indexOf('(') + 1, t.sql.lastIndexOf(')')).replace(/--[^\n]*/g, '');
      const cols = inner
        .split(/,(?![^()]*\))/)
        .map((p) => p.trim().split(/\s+/))
        .filter((w) => w[0] && !/^(primary|unique|foreign|check|constraint)$/i.test(w[0]))
        .map((w) => w[0].replace(/"/g, '') + (/^(text|integer|real|numeric)$/i.test(w[1] ?? '') ? ` ${w[1].toUpperCase()}` : ''));
      return `${t.name}(${cols.join(', ')})`;
    })
    .join('\n');
}

// ---------- the model ----------
export type Msg = { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; name?: string };
export type AiRun = (messages: Msg[], withTools: boolean) => Promise<any>;
export interface ToolCall { name: string; args: any }

const asArgs = (a: unknown) => {
  if (typeof a !== 'string') return a ?? {};
  try {
    return JSON.parse(a);
  } catch {
    return {};
  }
};

/** Tool calls from a Workers AI reply, in any of the shapes models return them. */
export function parseToolCalls(out: any): ToolCall[] {
  const list = out?.tool_calls ?? out?.choices?.[0]?.message?.tool_calls ?? [];
  if (list.length) return list.map((c: any) => ({ name: c.name ?? c.function?.name, args: asArgs(c.arguments ?? c.function?.arguments) }));
  // Some models write the call as JSON text instead of using tool_calls.
  const text = String(out?.response ?? '').trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const j = JSON.parse(text);
      if (typeof j.name === 'string') return [{ name: j.name, args: j.parameters ?? j.arguments ?? {} }];
    } catch {
      /* plain text */
    }
  }
  return [];
}

const textOf = (out: any) => String(out?.response ?? out?.choices?.[0]?.message?.content ?? '').trim();

/** The answer without its closing "Source: …" line, and that line apart. */
export function splitSource(text: string): { answer: string; source: string | null } {
  const m = text.match(/(?:^|\n)\s*\**source:?\**\s*:?\s*(.+?)\s*$/i);
  return m ? { answer: text.slice(0, m.index).trim(), source: m[1].replace(/\*+/g, '').trim() } : { answer: text.trim(), source: null };
}

export async function askAssistant(o: {
  ai: AiRun;
  tools: Record<string, (args: any) => Promise<unknown>>;
  system: string;
  question: string;
  context: string;
  history: { q: string; a: string }[];
}) {
  const messages: Msg[] = [{ role: 'system', content: o.system }];
  for (const h of o.history) messages.push({ role: 'user', content: h.q }, { role: 'assistant', content: h.a });
  messages.push({ role: 'user', content: o.context ? `${o.question}\n\n---\nWhat the person has open:\n${o.context}` : o.question });
  const calls: { name: string; ok: boolean }[] = [];
  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS;
    const out = await o.ai(messages, !last);
    const wanted = last ? [] : parseToolCalls(out);
    if (!wanted.length) {
      let reply = splitSource(textOf(out));
      // The model sometimes sends only its Source line: ask once more for the answer itself.
      if (!reply.answer) {
        messages.push({ role: 'assistant', content: textOf(out) }, { role: 'user', content: 'Write the answer itself now, using the data above, then the Source line.' });
        reply = splitSource(textOf(await o.ai(messages, false)));
      }
      if (!reply.answer) throw new Error('The model gave no answer.');
      return { ...reply, calls };
    }
    for (const c of wanted) {
      let result: string;
      let ok = true;
      try {
        const fn = o.tools[c.name];
        if (!fn) throw new Error(`There is no tool called ${c.name}.`);
        result = JSON.stringify(await fn(c.args)).slice(0, 12000);
      } catch (e) {
        ok = false;
        result = `Error: ${(e as Error).message}`;
      }
      calls.push({ name: c.name, ok });
      messages.push({ role: 'assistant', content: JSON.stringify({ name: c.name, arguments: c.args }) }, { role: 'tool', name: c.name, content: result });
    }
  }
  return { answer: 'I could not put an answer together. Please try asking another way.', source: null, calls };
}

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'query_database',
      description: `Run one read-only SQLite SELECT on the HM Operations database and get the rows back (at most ${MAX_ROWS}). Aggregate in SQL (SUM, GROUP BY) rather than fetching many rows.`,
      parameters: { type: 'object', properties: { sql: { type: 'string', description: 'One SELECT statement' } }, required: ['sql'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'roastery_stock',
      description:
        'The Roastery stock now: every item (green beans and roasted coffee) with its group, kind (green or roasted), unit, latest count and the date counted. Use it for any question about roastery stock.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'week_overview',
      description:
        'The Roastery weekly report for one week (Sunday to Saturday): green coffee roasted vs plan, roasted out, roast loss, batches by blend, packed output by product, days on hand per stock group, B2B progress, orders due, the 12-week trend and what needs attention.',
      parameters: { type: 'object', properties: { week: { type: 'string', description: 'The Sunday the week starts, YYYY-MM-DD. Leave out for the last complete week.' } } },
    },
  },
];

function systemPrompt(today: string, schema: string) {
  return `You are the HM Operations assistant for Half Million (HM), a specialty coffee company in Saudi Arabia. You help the leadership team.
Today is ${today} (Riyadh). Weeks run Sunday to Saturday. Departments: Roastery (roasting, packing, green bean stock, green bean orders and samples, B2B, maintenance, gas) and Warehouse (stock across the warehouses, from Oracle On Hand reports).

How to answer:
- For any figure about HM, get it with a tool or take it from what the person has open. Never make up an HM figure.
- If the data does not hold the answer, say in one short line what is missing, then still help: general knowledge, a method, or an estimate, clearly labelled.
- Forecasts: work from the history you fetched, say what the forecast rests on (for example "average of the last 8 weeks"), and call it an estimate.
- General questions, about coffee or anything else, are fine: answer them.
- Lead with the answer, then a few short lines of support. Plain English, units (t, kg, SAR), dates like 13 Dec. No tables wider than 4 columns.
- Finish with one line starting "Source:" followed by "HM data (what you used)", "Estimate from HM data (what you used)" or "General knowledge".

Database notes:
- roastery_weeks: one row per week_start (a Sunday); weekly_tons = green coffee roasted that week, planned_tons = plan, as typed by the roastery.
- roastery_production: quantity packed per product per date; kg = quantity * roastery_products.kg_per_unit.
- Roastery stock now: use the roastery_stock tool, not SQL. Item names differ from the words people use (for example "Drip Ethiopian" is roasted, group "Ethiopia Drip"): match on group and item names loosely, and say whether a figure is green or roasted.
- roastery_stock_levels: stock counts per item and date; an item's current stock is its latest row. Items belong to roastery_stock_groups (kind green or roasted); days on hand = group stock / monthly_target * 30, under 7 is low.
- roastery_orders: green bean orders (status ordered, on_the_way, arrived), eta = expected arrival.
- roastery_b2b: per month and product, required vs completed.
- roastery_green_samples: result approved, not_approved or pending.
- audit_log: every change in the app (at, action, entity, details).
- Warehouse figures are not in the database, so never query it for them: answer from the Warehouse snapshot in what the person has open. SOH means stock on hand. Dead stock means the snapshot's stagnant stock. If the snapshot lacks the figure, say so and point to the Warehouse screen that has it.

Tables:
${schema}`;
}

// ---------- the route ----------
const r = new Hono<AppEnv>();

const usedToday = async (db: D1Database, today: string) =>
  // Answered questions and ones being answered count; failed ones do not.
  (await db.prepare("SELECT COUNT(*) AS n FROM assistant_log WHERE date(at, '+3 hours') = ? AND (ok = 1 OR answer IS NULL)").bind(today).first<{ n: number }>())?.n ?? 0;

r.get('/usage', async (c) => {
  const today = riyadhDate(new Date());
  return c.json({ used: await usedToday(c.env.DB, today), limit: DAILY_LIMIT });
});

r.post('/', async (c) => {
  const b = await body(c);
  const question = String(b.question ?? '').trim().slice(0, 1000);
  if (!question) fail(400, 'Type a question.');
  const context = String(b.context ?? '').slice(0, 14000);
  const history = (Array.isArray(b.history) ? b.history : [])
    .slice(-3)
    .map((h: any) => ({ q: String(h?.q ?? '').slice(0, 1000), a: String(h?.a ?? '').slice(0, 2000) }))
    .filter((h: { q: string; a: string }) => h.q && h.a);

  const db = c.env.DB;
  const today = riyadhDate(new Date());
  const used = await usedToday(db, today);
  if (used >= DAILY_LIMIT) fail(429, `The assistant has answered its ${DAILY_LIMIT} questions for today. It is available again tomorrow.`);
  const user = c.get('user');
  const log = await db.prepare('INSERT INTO assistant_log (user_id, question) VALUES (?, ?) RETURNING id').bind(user.id, question).first<{ id: number }>();

  const { results } = await db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL ORDER BY name").all<{ name: string; sql: string }>();
  const lastWeek = addDays(weekStart(today), -7);
  const ai: AiRun = (messages, withTools) => c.env.AI.run(MODEL as any, { messages, ...(withTools ? { tools: TOOLS } : {}), max_tokens: 1200 } as any);
  try {
    const out = await askAssistant({
      ai,
      system: systemPrompt(today, schemaText(results)),
      question,
      context,
      history,
      tools: {
        query_database: async (a) => (await db.prepare(readOnlySql(a?.sql)).all()).results,
        roastery_stock: async () =>
          (
            await db
              .prepare(
                `SELECT g.kind, g.name AS stock_group, i.name AS item, g.unit, l.quantity, l.date AS counted_on
                 FROM roastery_stock_items i JOIN roastery_stock_groups g ON g.id = i.group_id
                 LEFT JOIN roastery_stock_levels l ON l.item_id = i.id AND l.date = (SELECT MAX(date) FROM roastery_stock_levels WHERE item_id = i.id)
                 WHERE i.active = 1 ORDER BY g.kind, g.sort_order, i.sort_order`,
              )
              .all()
          ).results,
        week_overview: async (a) => {
          const w = /^\d{4}-\d{2}-\d{2}$/.test(a?.week ?? '') ? weekStart(a.week) : lastWeek;
          return loadOverview(db, w, today);
        },
      },
    });
    await db.prepare('UPDATE assistant_log SET answer = ?, source = ?, tools = ?, ok = 1 WHERE id = ?').bind(out.answer, out.source, JSON.stringify(out.calls), log!.id).run();
    return c.json({ answer: out.answer, source: out.source, used: used + 1, limit: DAILY_LIMIT });
  } catch (e) {
    await db.prepare('UPDATE assistant_log SET answer = ?, ok = 0 WHERE id = ?').bind(`Error: ${(e as Error).message}`.slice(0, 500), log!.id).run();
    console.error('assistant failed', e);
    fail(502, 'The assistant could not answer just now. Please try again in a minute.');
  }
});

export default r;
