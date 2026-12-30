// One-off, 30 Dec 2026: the roastery's own bean names in a month's roasting sheet, and its three new beans as columns
// before REJECTION. Reads a sheet's JSON, prints the new one. Every existing figure must stay the same, or it stops.
import { readFileSync, writeFileSync } from 'node:fs';
import { addr, evaluate, parseAddr, type Cell, type SheetData } from '../worker/sheet';
import { readLayout, valueOf } from '../worker/roast-sheet';

const NAMES: Record<string, string> = {
  'ESPRESSO P25': 'Roasted Coffee Beans Blend (AAA & AA), P25',
  'ESPRESSO GUJI': 'Ethiopian GUJI Espresso',
  'ESPRESSO P60': 'Roasted Coffee Beans Blend (AAA & AA), P60',
  'DRIP P25': 'Roasted Coffee Beans (drip) (Blend), P25',
  'DRIP P60': 'Roasted Coffee Beans (drip) (Blend), P60',
  'ETHI B2C': 'Roasted Coffee Beans (Ethiopian) B2C',
  'COLOMBIA B2C': 'Roasted Coffee Beans (Colombian) B2C',
  'BRAZIL B2C': 'Roasted Coffee Beans (Brazilian) B2C',
  'Drip Ethiopia': 'ROASTED COFFEE ETHIOPIAN (DRIP)',
  Tiramisso: 'Roasted Coffee Beans Ethiopian For Bakery (Tramisu)',
  'Gedeb B2C': 'Roasted Coffee Beans (GEDEB) B2C',
  'Ethiopia Blend': 'Roasted Coffee Beans Ethiopian drip blend',
  Uganda: 'Roasted Coffee Beans Uganda Beans',
  'Costarica B2C': 'Roasted Coffee Beans (Costarica) B2C',
  'Passion Fruit B2C': 'Roasted Coffee Beans (Passion Fruit) B2C',
  'Banko Gotiti': 'Roasted Coffee Beans (Banko Gotiti) B2C',
  'Uganda mananasi BC2': 'Roasted Coffee Beans Uganda Mananasi B2C',
  'Golden fruit B2C': 'Roasted Coffee Beans Colombia Golden Fruit',
};
const NEW = ['UFO FILTER DRIP COFFEE – HALF MILLION BLEND', 'UFO FILTER DRIP COFFEE - ETHIOPIA', 'Roasted Coffee Beans (drip) (Brazil)'];

const [src, out] = process.argv.slice(2);
const old: SheetData = JSON.parse(readFileSync(src, 'utf8'));
const L = readLayout(old)!;
const at = L.cols.find((c) => c.kind === 'rejection')!.col;
const move = (a: string) => {
  const p = parseAddr(a)!;
  return addr(p.col >= at ? p.col + NEW.length : p.col, p.row);
};
const moveRefs = (f: string) => f.replace(/\$?([A-Z]{1,3})\$?(\d+)/g, (_, c, r) => move(c + r));

const cells: Record<string, Cell> = {};
for (const [a, c] of Object.entries(old.cells)) cells[move(a)] = c.f != null ? { ...c, f: moveRefs(c.f) } : c;
for (const c of L.cols.filter((x) => x.kind === 'blend')) {
  if (!NAMES[c.label]) throw new Error(`No new name for ${c.label}`);
  const a = c.letter + (L.days[0].row - 1);
  cells[a] = { ...cells[a], v: NAMES[c.label] };
}
const first = L.days[0].row;
const batches = L.table.find((t) => /BATCH/i.test(t.label))!.row;
NEW.forEach((name, i) => {
  const col = at + i;
  for (let r = 1; r <= batches + 3; r++) {
    const s = old.cells[addr(at - 1, r)]?.s; // looks like the bean before it
    const v: Cell = r === first - 1 ? { v: name } : r === batches ? { f: `SUM(${addr(col, first)}:${addr(col, batches - 1)})` } : {};
    if (s != null || Object.keys(v).length) cells[addr(col, r)] = { ...(s != null ? { s } : {}), ...v };
  }
});
const letters = (a: string) => a.replace(/\d+$/, '');
const data: SheetData = {
  ...old,
  cells,
  merges: old.merges.map((m) => m.split(':').map(move).join(':')),
  cols: Object.fromEntries([...Object.entries(old.cols).map(([c, w]) => [letters(move(`${c}1`)), w]), ...NEW.map((_, i) => [letters(addr(at + i, 1)), old.cols[letters(addr(at - 1, 1))]]).filter(([, w]) => w != null)]),
  maxCol: old.maxCol + NEW.length,
  ...(old.shifts ? { shifts: Object.fromEntries(Object.entries(old.shifts).map(([a, s]) => [move(a), s])) } : {}),
  askDrip: letters(addr(at + 2, 1)),
};
const before = evaluate(old.cells);
const after = evaluate(data.cells);
let same = 0;
for (const [a, c] of Object.entries(old.cells)) {
  if (parseAddr(a)!.row === first - 1) continue;
  const [x, y] = [valueOf(old, before, a), valueOf(data, after, move(a))];
  if (JSON.stringify(x) !== JSON.stringify(y) || c.d !== data.cells[move(a)].d) throw new Error(`${a} changed from ${JSON.stringify(x)} to ${JSON.stringify(y)}`);
  same++;
}
writeFileSync(out, JSON.stringify(data));
console.log(`${same} cells keep their value; ${readLayout(data)!.cols.length} columns: ${readLayout(data)!.cols.map((c) => `${c.letter} ${c.kind}`).join(', ')}`);
