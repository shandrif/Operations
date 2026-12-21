// Loads the "AI Inventory V2" artifact into the app: its model snapshot (DATA, history to 26 Oct 2026) for KV, and the
// team's documents (uploads, settings, delivery plans, overrides...) as SQL for inv_docs. Replaces what is there.
//
//   node scripts/import_inventory.mjs --html art.html --docs docs.json --data inventory-data.json --sql inventory.sql
//
// art.html is the artifact's page; docs.json is {"<collection>": {"<id>": <data>}} from the artifact's database.
import fs from 'node:fs';
import vm from 'node:vm';

const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`--${k} is required`);
  return process.argv[i + 1];
};
const html = fs.readFileSync(arg('html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const dataJs = scripts.find((s) => s.includes('const DATA='));
if (!dataJs) throw new Error('No DATA in the page');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(`${dataJs}\n;globalThis.__DATA = DATA;`, ctx);
const data = JSON.stringify(ctx.__DATA);
fs.writeFileSync(arg('data'), data);

const COLS = new Set(['up', 'cfg', 'dec', 'camp', 'ntc', 'kpi', 'expm', 'wf', 'ovr', 'hf']);
const docs = JSON.parse(fs.readFileSync(arg('docs'), 'utf8'));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = ['DELETE FROM inv_docs;'];
let n = 0;
for (const [col, m] of Object.entries(docs)) {
  if (!COLS.has(col)) throw new Error(`Unknown collection ${col}`);
  for (const [id, d] of Object.entries(m)) {
    // A statement is at most 100 KB: large documents are written in parts.
    const text = JSON.stringify(d);
    const CH = 80_000;
    sql.push(`INSERT INTO inv_docs (col, id, data) VALUES (${q(col)}, ${q(id)}, ${q(text.slice(0, CH))});`);
    for (let k = CH; k < text.length; k += CH)
      sql.push(`UPDATE inv_docs SET data = data || ${q(text.slice(k, k + CH))} WHERE col = ${q(col)} AND id = ${q(id)};`);
    n++;
  }
}
fs.writeFileSync(arg('sql'), `${sql.join('\n')}\n`);
console.log(`model ${(data.length / 1e6).toFixed(2)} MB, ${n} documents`);
