// Inventory rules, copied from the "AI Inventory V2" artifact (version of 20 Dec 2026) so the app gives the same
// numbers for the same Oracle uploads. Each rule names the artifact function it comes from.

export const WAREHOUSES = [
  'Main WH',
  'Main WH-2',
  'Production Main WH',
  'Jeddah WH',
  'Madina WH',
  'Alkhobar WH',
  'Al-Qassim WH',
  'Tabuk WH',
  'Khamis Mushait WH',
] as const;

/** Item categories by the first two letters of the code (artifact: CATN). */
export const CATEGORIES: Record<string, string> = {
  PK: 'Packaging',
  RM: 'Raw materials',
  CN: 'Operating supplies',
  FG: 'Finished goods',
  SP: 'SP',
  WP: 'WP',
};
export const categoryOf = (item: string) => String(item).slice(0, 2).toUpperCase();

// ---------- warehouses (artifact: normWh, whOf) ----------

export function normWh(s: string) {
  let x = String(s || '')
    .toLowerCase()
    .replace(/warehouse|wh/g, '')
    .replace(/[^a-z0-9]/g, '');
  x = x.replace(/^al(?=[a-z])/, '');
  return ({ madinah: 'madina', medina: 'madina' } as Record<string, string>)[x] ?? x;
}
const AUTO = new Map(WAREHOUSES.map((w) => [normWh(w), w]));
/** The warehouse an Oracle organisation name stands for, or null for any other organisation. */
export const whOf = (v: string): string | null => AUTO.get(normWh(v)) ?? null;

// ---------- subinventories (artifact: MAINSUB, SUBTAB, subClass) ----------

export type SubClass = 'main' | 'stg' | 'def' | 'exp' | 'slow';
export const SUB_CLASS_LABEL: Record<Exclude<SubClass, 'main'>, string> = {
  def: 'Defective',
  exp: 'Expired',
  slow: 'Slow / held',
  stg: 'Stage (staged for shipping)',
};

const MAINSUB: Record<string, string> = {
  'Main WH': 'SW10111',
  'Main WH-2': 'SW10114',
  'Production Main WH': 'SW10121',
  'Jeddah WH': 'SW20111',
  'Madina WH': 'SW20411',
  'Alkhobar WH': 'SW30211',
  'Khamis Mushait WH': 'SW50311',
  'Al-Qassim WH': 'SW10411',
  'Tabuk WH': 'SW40113',
};
// The team's subinventory table (15 Nov 2026): main, rcv (Receiving, counted like main), def (defective; expired for food).
const SUBTAB: Record<string, 'main' | 'rcv' | 'def'> = {
  SW10111: 'main', SW10112: 'rcv', SW10113: 'def', SW10114: 'main', SW10115: 'rcv', SW10116: 'def',
  SW10121: 'main', SW10122: 'rcv', SW10123: 'def', SW10411: 'main', SW10412: 'rcv', SW10413: 'def',
  SW20111: 'main', SW20112: 'rcv', SW20113: 'def', SW20411: 'main', SW20412: 'rcv', SW20413: 'def',
  SW30211: 'main', SW30212: 'rcv', SW30213: 'def', SW40113: 'main', SW40112: 'rcv', SW40111: 'def',
  SW50311: 'main', SW50312: 'rcv', SW50313: 'def',
};

/** Food items, by category and name (artifact: autoFood). */
export function autoFood(item: string, name: string) {
  const c = categoryOf(item);
  const n = String(name || '');
  if (c === 'PK' || c === 'SP') return false;
  if (c === 'RM' || c === 'WP') return true;
  if (c === 'FG') return !/\bmug\b|umbrella|tote|clay cup|كوب|مق /i.test(n);
  if (c === 'CN') return /sugar|steviana|berean water|berain water/i.test(n) && !/spray bottle/i.test(n);
  return false;
}
// Dated non-food items (cleaners and sanitizers) that carry expiry like food (artifact: DATED0).
const DATED0 = ['CN01020004', 'CN01020005', 'CN01020006', 'CN01020007', 'CN01020008', 'CN01020009', 'CN01020010', 'CN01020011', 'CN01020015'];

export function subClass(w: string, sub: string, item: string, it: { name: string; mug: boolean }): SubClass {
  const s = String(sub || '').trim().toUpperCase();
  if (!s) return 'main';
  if (/^STAGE/.test(s)) return 'stg';
  const food = () => (it.mug ? false : DATED0.includes(item) ? true : autoFood(item, it.name));
  const t = SUBTAB[s];
  if (t) return t === 'rcv' ? 'main' : t === 'def' ? (food() ? 'exp' : 'def') : t;
  if (!MAINSUB[w] || MAINSUB[w] === s) return 'main';
  if (/2$/.test(s)) return 'main'; // team decision: Receiving (codes ending in 2) counts like main
  if (/3$/.test(s)) return autoFood(item, it.name) ? 'exp' : 'def';
  return 'slow';
}

// ---------- mugs (artifact: MUGCAT, mugSet, isMugR) ----------

export type MugGroup = 'hot' | 'cold' | 'stan';
/** The team's mug catalogue («Mug SOH Monitoring Report», 20 Dec 2026): code → [photo, group, row, team name,
 * link: 0 matched · 1 guessed, to confirm · 2 variant shown with the base design's photo]. Variants have no group. */
export const MUGCAT: Record<string, [string | null, MugGroup | '', number, string, 0 | 1 | 2]> = {
  FG04010017: ["r3.jpg", "hot", 3, "Hot mug black", 0],
  FG04010016: ["r4.jpg", "hot", 4, "Hot mug green", 0],
  FG04010018: ["r5.jpg", "hot", 5, "Hot mug beige", 0],
  FG04010021: ["r6.jpg", "hot", 6, "Purpul Hot mug", 0],
  FG04010019: ["r7.jpg", "hot", 7, "ND Hot mug", 0],
  FG04010020: ["r8.jpg", "hot", 8, "Light Pink hot Hot", 0],
  FG04010022: ["r10.jpg", "hot", 10, "Power Hot", 0],
  FG04010077: [null, "hot", 11, "OLD HOT MUG – AL HARAM BLACK", 0],
  FG04010076: ["r12.jpg", "hot", 12, "OLD HOT MUG – AL HARAM GREEN", 0],
  FG04010078: ["r13.jpg", "hot", 13, "OLD HOT MUG – AL HARAM BEIGE", 0],
  FG04010035: ["r14.jpg", "hot", 14, "Light Pink hot and Cold", 1],
  FG04010036: ["r15.jpg", "hot", 15, "Purpul Hot & cold", 1],
  FG04010039: ["r16.jpg", "hot", 16, "Brown Hot & cold KHOZAMA", 1],
  FG04010056: ["r17.jpg", "hot", 17, "Peach Hot and cold", 0],
  FG04010057: ["r18.jpg", "hot", 18, "Blue Hot and cold", 0],
  FG04010058: ["r19.jpg", "hot", 19, "Yellow hot and cold", 0],
  FG04010053: ["r20.jpg", "hot", 20, "Voilate Hot and cold JACARANDA", 0],
  FG04010080: ["r21.jpg", "hot", 21, "WINETR CHERRY MUG", 0],
  FG04010079: ["r22.jpg", "hot", 22, "ESPRESSO MUG", 0],
  FG04010052: ["r23.jpg", "hot", 23, "Haram Mug Black", 0],
  FG04010050: ["r24.jpg", "hot", 24, "Haram Mug Beige", 0],
  FG04010051: ["r25.jpg", "hot", 25, "Haram Mug Green", 0],
  FG04010063: ["r26.jpg", "hot", 26, "Hot & Cold Mug Light Green", 0],
  FG04010065: ["r27.jpg", "hot", 27, "Hot & Cold Mug Beige", 0],
  FG04010064: ["r28.jpg", "hot", 28, "Hot & Cold Mug Black", 0],
  FG04010075: ["r29.jpg", "hot", 29, "Matcha MUG", 0],
  FG04010112: ["r30.jpg", "hot", 30, "Sanad Mug Sky", 0],
  FG04010113: ["r31.jpg", "hot", 31, "Sanad Mug Garden", 0],
  FG04010066: ["r32.jpg", "hot", 32, "Lime Mug", 0],
  FG04010003: ["r35.jpg", "cold", 35, "Cold mug black", 0],
  FG04010002: ["r36.jpg", "cold", 36, "Cold mug green", 0],
  FG04010004: ["r37.jpg", "cold", 37, "Cold mug beige", 0],
  FG04010007: ["r38.jpg", "cold", 38, "Purpul Cold Mug", 0],
  FG04010005: ["r39.jpg", "cold", 39, "ND Cold mug", 0],
  FG04010006: ["r40.jpg", "cold", 40, "Light Pink cold", 0],
  FG04010008: ["r42.jpg", "cold", 42, "Power COLD", 0],
  FG04010068: ["r43.jpg", "cold", 43, "Peach cold", 0],
  FG04010070: ["r44.jpg", "cold", 44, "Blue cold", 0],
  FG04010069: ["r45.jpg", "cold", 45, "Yellow cold", 0],
  FG04010048: ["r47.jpg", "stan", 47, "20oz Mug Peach", 0],
  FG04010046: ["r48.jpg", "stan", 48, "20oz Mug Beige", 0],
  FG04010071: ["r49.jpg", "stan", 49, "Stanley Mug - Yellow 20oz", 0],
  FG04010073: ["r50.jpg", "stan", 50, "Stanley Mug - Blue 20oz", 0],
  FG04010087: ["r51.jpg", "stan", 51, "Stanley Winter - Black 20oz", 0],
  FG04010083: ["r52.jpg", "stan", 52, "Stanley Winter - Cherry 20oz", 0],
  FG04010085: ["r53.jpg", "stan", 53, "Stanley Winter - Espresso 20oz", 0],
  FG04010043: ["r54.jpg", "stan", 54, "40oz Mug Beige", 0],
  FG04010045: ["r55.jpg", "stan", 55, "40oz Mug Peach", 0],
  FG04010074: ["r56.jpg", "stan", 56, "Stanley Mug - Blue 40oz", 0],
  FG04010072: ["r57.jpg", "stan", 57, "Stanley Mug - Yellow 40oz", 0],
  FG04010086: ["r58.jpg", "stan", 58, "Stanley Winter - Black 40oz", 0],
  FG04010082: ["r59.jpg", "stan", 59, "Stanley Winter - Cherry 40oz", 0],
  FG04010084: ["r60.jpg", "stan", 60, "Stanley Winter - Espresso 40oz", 0],
  FG04010023: ["r4.jpg", "", 0, "", 2],
  FG04010024: ["r3.jpg", "", 0, "", 2],
  FG04010025: ["r5.jpg", "", 0, "", 2],
  FG04010026: ["r36.jpg", "", 0, "", 2],
  FG04010027: ["r35.jpg", "", 0, "", 2],
  FG04010028: ["r37.jpg", "", 0, "", 2],
  FG04010029: ["r7.jpg", "", 0, "", 2],
  FG04010009: ["r39.jpg", "", 0, "", 2],
  FG04010032: ["r10.jpg", "", 0, "", 2],
  FG04010094: ["r20.jpg", "", 0, "", 2],
  FG04010059: ["r26.jpg", "", 0, "", 2],
  FG04010060: ["r28.jpg", "", 0, "", 2],
  FG04010061: ["r27.jpg", "", 0, "", 2],
  FG04010037: ["r14.jpg", "", 0, "", 2],
  FG04010038: ["r15.jpg", "", 0, "", 2],
  FG04010062: ["r16.jpg", "", 0, "", 2],
};
export const MUG_GROUPS: [MugGroup | 'oth', string][] = [
  ['hot', 'Hot and hot & cold mugs'],
  ['cold', 'Cold mugs'],
  ['stan', 'Stanley'],
  ['oth', 'Other mugs, not in the daily mug report'],
];
/** Report columns: regions, Riyadh being three warehouses (artifact: MGW). */
export const MUG_COLS: [string, string, string[]][] = [
  ['ry', 'Riyadh', ['Main WH', 'Main WH-2', 'Production Main WH']],
  ['jd', 'Jeddah', ['Jeddah WH']],
  ['md', 'Madina', ['Madina WH']],
  ['km', 'Khamis', ['Khamis Mushait WH']],
  ['kb', 'Khobar', ['Alkhobar WH']],
  ['bq', 'Buraidah', ['Al-Qassim WH']],
  ['tb', 'Tabuk', ['Tabuk WH']],
];

/** Catalogue mugs plus every item whose name, in any source, contains "mug". */
export function mugSet(names: Iterable<[string, string | null | undefined]>) {
  const S = new Set(Object.keys(MUGCAT));
  for (const [i, n] of names) if (i && n && /mug/i.test(n)) S.add(i);
  return S;
}
/** Items in the mug report: mugs, but not PK codes (stickers, boxes). */
export const inMugReport = (S: Set<string>, item: string) => S.has(item) && !/^PK/i.test(item);

// ---------- lines (artifact: applyUploads) ----------

export interface BaseLine {
  w: string;
  i: string;
  n: string;
  u: string;
}
export interface MoveLine {
  w: string;
  i: string;
  name: string;
  uom: string;
}
export interface OnhandRow {
  w: string;
  i: string;
  desc: string;
  uom: string;
  /** Quantity by subinventory; '' for quantity with no subinventory. */
  subs: Record<string, number>;
}
export interface Line {
  w: string;
  i: string;
  n: string;
  u: string;
  cat: string;
  /** Usable stock: main and Receiving subinventories. */
  st: number;
  /** Stock that is not usable, by class. */
  nu: Partial<Record<Exclude<SubClass, 'main'>, number>> | null;
  subs: Record<string, number> | null;
}

/**
 * The item/warehouse lines and their stock: the snapshot lines, plus lines that moved in an uploaded day, plus on-hand
 * lines of known items that are not on the excluded list (team rule: no 2026 movement → left out).
 */
export function buildLines(src: { base: BaseLine[]; excluded: Iterable<string>; moves: MoveLine[]; onhand: OnhandRow[] | null; mugs?: Set<string> }): Line[] {
  const { base, onhand } = src;
  const mk = (b: { w: string; i: string; n: string; u: string }): Line => ({ ...b, cat: categoryOf(b.i), st: 0, nu: null, subs: null });
  const map = new Map<string, Line>(base.map((l) => [`${l.w}|${l.i}`, mk(l)]));
  if (!src.moves.length && !onhand) return [...map.values()];
  const firstBase = new Map<string, BaseLine>();
  for (const l of base) if (!firstBase.has(l.i)) firstBase.set(l.i, l);
  const excluded = new Set(src.excluded);
  const moved = new Set(src.moves.map((m) => `${m.w}|${m.i}`));
  const add = (w: string, i: string, n: string, u: string) => {
    const ex = firstBase.get(i);
    const l = mk({ w, i, n: ex ? ex.n : n || i, u: ex ? ex.u : u || '' });
    map.set(`${w}|${i}`, l);
    return l;
  };
  for (const m of src.moves) if (!map.has(`${m.w}|${m.i}`)) add(m.w, m.i, m.name, m.uom);
  if (onhand) {
    const mugs = src.mugs ?? mugSet([...base.map((l) => [l.i, l.n] as [string, string]), ...onhand.map((r) => [r.i, r.desc] as [string, string])]);
    const split = (r: OnhandRow, name: string) => {
      let use = 0;
      const nu: Line['nu'] = {};
      for (const [sub, q] of Object.entries(r.subs)) {
        const c = subClass(r.w, sub, r.i, { name, mug: mugs.has(r.i) });
        if (c === 'main') use += +q || 0;
        else nu[c] = (nu[c] ?? 0) + (+q || 0);
      }
      return { st: use, nu: Object.keys(nu).length ? nu : null, subs: { ...r.subs } };
    };
    const rows = new Map(onhand.map((r) => [`${r.w}|${r.i}`, r]));
    for (const [k, l] of map) {
      const r = rows.get(k);
      Object.assign(l, r ? split(r, l.n) : { st: 0, nu: null, subs: null });
    }
    for (const [k, r] of rows) {
      if (map.has(k) || !(moved.has(k) || (firstBase.has(r.i) && !excluded.has(k)))) continue;
      const l = add(r.w, r.i, r.desc, r.uom);
      Object.assign(l, split(r, l.n));
    }
  }
  return [...map.values()];
}

// ---------- mug report (artifact: mugSOH, renderMugs) ----------

export interface MugRow {
  i: string;
  /** The team's name for it, else the system name. */
  name: string;
  sys: string;
  uom: string;
  img: string | null;
  link: 0 | 1 | 2 | null;
  q: Record<string, number>;
  t: number;
}

export function mugReport(lines: Line[], mugs: Set<string>) {
  const W = new Map<string, { n: string; u: string; q: Record<string, number>; t: number }>();
  for (const l of lines) {
    if (!inMugReport(mugs, l.i)) continue;
    const col = MUG_COLS.find((c) => c[2].includes(l.w));
    if (!col) continue;
    const o = W.get(l.i) ?? { n: l.n, u: l.u, q: {}, t: 0 };
    o.q[col[0]] = (o.q[col[0]] ?? 0) + (+l.st || 0);
    o.t += +l.st || 0;
    if (!o.n) o.n = l.n;
    if (!o.u) o.u = l.u;
    W.set(l.i, o);
  }
  const row = (i: string): MugRow => {
    const o = W.get(i) ?? { n: '', u: '', q: {}, t: 0 };
    const c = MUGCAT[i];
    return { i, name: c?.[3] || o.n || i, sys: o.n, uom: o.u, img: c?.[0] ?? null, link: c ? c[4] : null, q: o.q, t: o.t };
  };
  const groups = MUG_GROUPS.map(([key, label]) => ({
    key,
    label,
    rows:
      key === 'oth'
        ? [...W.entries()].filter(([i, o]) => !MUGCAT[i] && o.t > 0).sort((a, b) => b[1].t - a[1].t).map(([i]) => row(i))
        : Object.entries(MUGCAT).filter(([, c]) => c[1] === key).sort((a, b) => a[1][2] - b[1][2]).map(([i]) => row(i)),
  }));
  const cols: Record<string, number> = {};
  let total = 0;
  for (const g of groups) {
    if (g.key === 'oth') continue;
    for (const r of g.rows) {
      for (const [k, v] of Object.entries(r.q)) cols[k] = (cols[k] ?? 0) + v;
      total += r.t;
    }
  }
  return { groups, cols, total };
}
