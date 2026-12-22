import { describe, expect, it } from 'vitest';
import { askAssistant, DAILY_LIMIT, parseToolCalls, readOnlySql, schemaText, splitSource, type AiRun } from './assistant';

describe('readOnlySql', () => {
  it('lets one SELECT or WITH through, capped at 60 rows', () => {
    expect(readOnlySql('select * from roastery_weeks;')).toBe('SELECT * FROM (select * from roastery_weeks) LIMIT 60');
    expect(readOnlySql('WITH w AS (SELECT 1 AS x) SELECT x FROM w')).toBe('SELECT * FROM (WITH w AS (SELECT 1 AS x) SELECT x FROM w) LIMIT 60');
    expect(readOnlySql("SELECT replace(name, 'a', 'b') FROM roastery_products")).toContain('replace(name');
  });
  it('refuses anything that writes, and more than one statement', () => {
    for (const sql of [
      'DELETE FROM roastery_weeks',
      'UPDATE roastery_weeks SET weekly_tons = 0',
      'INSERT INTO roastery_days VALUES (1)',
      'REPLACE INTO roastery_days VALUES (1)',
      'DROP TABLE roastery_weeks',
      'PRAGMA table_info(users)',
      'SELECT 1; DELETE FROM roastery_weeks',
      'WITH x AS (SELECT 1) DELETE FROM roastery_weeks',
      'ATTACH DATABASE "x" AS y',
    ])
      expect(() => readOnlySql(sql), sql).toThrow();
  });
  it('keeps private tables out of reach', () => {
    expect(() => readOnlySql('SELECT password_hash FROM users')).toThrow(/not available/);
    expect(() => readOnlySql('SELECT * FROM email_state')).toThrow(/not available/);
    expect(() => readOnlySql('SELECT name FROM sqlite_master')).toThrow(/not available/);
    expect(() => readOnlySql('SELECT * FROM assistant_log')).toThrow(/not available/);
  });
});

describe('schemaText', () => {
  it('lists tables and columns in one line each, without private tables', () => {
    const s = schemaText([
      { name: 'roastery_days', sql: 'CREATE TABLE roastery_days (\n  date TEXT PRIMARY KEY, -- the day\n  day_off INTEGER NOT NULL DEFAULT 0,\n  note TEXT\n)' },
      { name: 'users', sql: 'CREATE TABLE users (id INTEGER, password_hash TEXT)' },
      { name: 'roastery_b2b', sql: 'CREATE TABLE roastery_b2b (month TEXT NOT NULL, product_id INTEGER REFERENCES roastery_products(id), required REAL, PRIMARY KEY (month, product_id))' },
    ]);
    expect(s).toBe('roastery_days(date TEXT, day_off INTEGER, note TEXT)\nroastery_b2b(month TEXT, product_id INTEGER, required REAL)');
  });
});

describe('parseToolCalls', () => {
  it('reads the Workers AI format, the OpenAI format and a call written out as text', () => {
    expect(parseToolCalls({ response: '', tool_calls: [{ name: 'query_database', arguments: { sql: 'SELECT 1' } }] })).toEqual([{ name: 'query_database', args: { sql: 'SELECT 1' } }]);
    expect(parseToolCalls({ choices: [{ message: { tool_calls: [{ function: { name: 'week_overview', arguments: '{"week":"2026-12-13"}' } }] } }] })).toEqual([{ name: 'week_overview', args: { week: '2026-12-13' } }]);
    expect(parseToolCalls({ response: '{"name": "query_database", "parameters": {"sql": "SELECT 2"}}' })).toEqual([{ name: 'query_database', args: { sql: 'SELECT 2' } }]);
    expect(parseToolCalls({ response: 'Week 51 roasted 54.9 t.' })).toEqual([]);
  });
});

describe('splitSource', () => {
  it('takes the closing source line off the answer', () => {
    expect(splitSource('54.9 t in week 51.\n\nSource: HM data (roastery_weeks)')).toEqual({ answer: '54.9 t in week 51.', source: 'HM data (roastery_weeks)' });
    expect(splitSource('Hello')).toEqual({ answer: 'Hello', source: null });
  });
  it('sees a reply that is only a source line as no answer', () => {
    expect(splitSource('Source: HM data (Warehouse snapshot)')).toEqual({ answer: '', source: 'HM data (Warehouse snapshot)' });
  });
});

describe('askAssistant', () => {
  const tools = {
    query_database: async (a: { sql: string }) => (a.sql.includes('roastery_weeks') ? [{ weekly_tons: 55.4 }] : []),
    week_overview: async () => ({ verdict: 'fine' }),
  };

  it('runs the tools the model asks for and returns its answer with the source', async () => {
    const seen: any[] = [];
    const ai: AiRun = async (messages) => {
      seen.push(messages);
      if (seen.length === 1) return { response: '', tool_calls: [{ name: 'query_database', arguments: { sql: "SELECT weekly_tons FROM roastery_weeks WHERE week_start = '2026-12-06'" } }] };
      return { response: 'Week 50 roasted 55.4 t of green coffee.\nSource: HM data (roastery_weeks)' };
    };
    const r = await askAssistant({ ai, tools, system: 'sys', question: 'Week 50?', context: '', history: [] });
    expect(r).toMatchObject({ answer: 'Week 50 roasted 55.4 t of green coffee.', source: 'HM data (roastery_weeks)' });
    expect(r.calls).toEqual([{ name: 'query_database', ok: true }]);
    expect(JSON.stringify(seen[1])).toContain('55.4');
  });

  it('hands a refused query back to the model so it can try again', async () => {
    let n = 0;
    const ai: AiRun = async (messages) => {
      n++;
      if (n === 1) return { tool_calls: [{ name: 'query_database', arguments: { sql: 'DELETE FROM roastery_weeks' } }] };
      expect(JSON.stringify(messages)).toContain('Only one read-only');
      return { response: 'I can only read data.' };
    };
    const r = await askAssistant({ ai, tools: { query_database: async (a: { sql: string }) => (readOnlySql(a.sql), []), week_overview: tools.week_overview }, system: 's', question: 'q', context: '', history: [] });
    expect(r.calls).toEqual([{ name: 'query_database', ok: false }]);
    expect(r.answer).toBe('I can only read data.');
  });

  it('stops after five rounds of tools and asks for an answer', async () => {
    let n = 0;
    const ai: AiRun = async (_m, withTools) => {
      n++;
      return withTools ? { tool_calls: [{ name: 'week_overview', arguments: {} }] } : { response: 'Done.' };
    };
    const r = await askAssistant({ ai, tools, system: 's', question: 'q', context: '', history: [] });
    expect(n).toBe(6);
    expect(r.answer).toBe('Done.');
  });

  it('asks again when the model gives only a source line, and gives up after that', async () => {
    let n = 0;
    const once: AiRun = async (messages) => {
      n++;
      return n === 1 ? { response: 'Source: HM data (Warehouse snapshot)' } : { response: `${messages.at(-1)!.content.startsWith('Write the answer') ? 'Mugs: 12,400 pcs.' : '?'}\nSource: HM data (Warehouse snapshot)` };
    };
    expect(await askAssistant({ ai: once, tools, system: 's', question: 'q', context: '', history: [] })).toMatchObject({ answer: 'Mugs: 12,400 pcs.' });
    const never: AiRun = async () => ({ response: 'Source: General knowledge' });
    await expect(askAssistant({ ai: never, tools, system: 's', question: 'q', context: '', history: [] })).rejects.toThrow(/no answer/);
  });

  it('allows 30 questions a day', () => {
    expect(DAILY_LIMIT).toBe(30);
  });
});
