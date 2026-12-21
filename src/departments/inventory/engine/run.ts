// Runs the artifact's engine headless: a page that accepts anything and draws nothing, and a database that is the
// app's (documents by collection, saved through the API). Used in the browser and in the tests.
import { createEngine } from './artifact.js';

export interface Doc {
  col: string;
  id: string;
  data: unknown;
}
export interface Store {
  /** Saves a document; the engine's own write calls this. */
  put(col: string, id: string, data: unknown): Promise<void>;
  del(col: string, id: string): Promise<void>;
}

// A page element that takes any property and call, and reads back as empty.
function stub(): any {
  const own: Record<PropertyKey, unknown> = {};
  const f = function () {};
  return new Proxy(f, {
    get(_t, k) {
      if (k in own) return own[k];
      if (k === Symbol.toPrimitive) return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      if (k === 'value' || k === 'textContent' || k === 'innerHTML' || k === 'id' || k === 'className') return '';
      if (k === 'dataset' || k === 'style') return (own[k] = {});
      if (k === 'classList') return { add() {}, remove() {}, toggle() {}, contains: () => false };
      if (k === 'closest' || k === 'getElementById') return () => null;
      if (k === 'querySelector') return () => stub();
      if (k === 'querySelectorAll') return () => [];
      return stub();
    },
    set(_t, k, v) {
      own[k] = v;
      return true;
    },
    apply: () => stub(),
    construct: () => stub(),
  });
}

/** Values for the artifact's form fields, by selector ('#ohd'); set them before calling the code that reads them. */
export const fields: Record<string, string> = {};

/** The engine with all the team's documents loaded; resolves once it has computed with them. */
export function startEngine(opts: { DATA: unknown; docs: Doc[]; store: Store; onChange?: () => void; role?: string; XLSX?: unknown }) {
  const subs: { path: string; col: boolean; fn: (s: unknown) => void }[] = [];
  const docs = new Map<string, Doc>(opts.docs.map((d) => [`${d.col}/${d.id}`, d]));
  const snapDoc = (d: Doc | undefined) => ({ exists: !!d, id: d?.id, data: () => d?.data });
  const deliver = (s: (typeof subs)[number]) => {
    if (s.col) s.fn({ docs: [...docs.values()].filter((d) => d.col === s.path).map((d) => snapDoc(d)) });
    else {
      const d = docs.get(s.path);
      if (d) s.fn(snapDoc(d));
    }
  };
  const changed = (col: string, id: string) => {
    for (const s of subs) if ((s.col && s.path === col) || (!s.col && s.path === `${col}/${id}`)) deliver(s);
  };
  const split = (p: string) => {
    const i = p.indexOf('/');
    return [p.slice(0, i), p.slice(i + 1)] as const;
  };
  const db = {
    doc: (p: string) => ({
      async set(body: unknown) {
        const [col, id] = split(p);
        await opts.store.put(col, id, body);
        docs.set(p, { col, id, data: JSON.parse(JSON.stringify(body)) });
        changed(col, id);
      },
      async delete() {
        const [col, id] = split(p);
        await opts.store.del(col, id);
        docs.delete(p);
        changed(col, id);
      },
      onSnapshot(fn: (s: unknown) => void) {
        const s = { path: p, col: false, fn };
        subs.push(s);
        queueMicrotask(() => deliver(s));
        return () => {};
      },
    }),
    collection: (name: string) => ({
      onSnapshot(fn: (s: unknown) => void) {
        const s = { path: name, col: true, fn };
        subs.push(s);
        queueMicrotask(() => deliver(s));
        return () => {};
      },
    }),
  };
  const mem = new Map<string, string>([['hm-v1-lang', 'en'], ['hm-v2-lang', 'en'], ['hm-v2-role', opts.role ?? 'wh']]);
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) };
  const doc = stub();
  // Form fields the artifact's code reads by id (e.g. the On Hand stock date, #ohd): the app sets them in `fields`.
  doc.querySelector = (sel: string) => (sel in fields ? { value: fields[sel] } : stub());
  doc.createElement = () => stub();
  const win = stub();
  let ready: () => void;
  const isReady = new Promise<void>((r) => (ready = r));
  let first = true;
  win.claude = {
    use: async (what: string) => (what === 'db' ? db : what === 'user' ? { id: async () => 'app', isOwner: async () => true } : null),
  };
  const observer = function () {
    return { observe() {}, disconnect() {} };
  };
  const engine = createEngine({
    document: doc,
    window: win,
    localStorage: storage,
    sessionStorage: storage,
    setTimeout: (f: () => void, ms?: number) => setTimeout(f, ms),
    clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    setInterval: () => 0,
    clearInterval: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Chart: function () {
      return stub();
    },
    XLSX: opts.XLSX ?? stub(),
    location: { hash: '' },
    navigator: { userAgent: '' },
    history: stub(),
    MutationObserver: observer,
    ResizeObserver: observer,
    IntersectionObserver: observer,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: () => 0,
    FileReader: stub,
    confirm: () => true,
    prompt: () => null,
    addEventListener: () => {},
    DATA: opts.DATA,
    HEADLESS: true,
    ON_CHANGE: () => {
      if (first) {
        first = false;
        ready();
      }
      opts.onChange?.();
    },
  });
  engine.DATA = opts.DATA; // the model snapshot (its date: DATA.snap)
  // No team documents at all: the engine's first compute is the answer.
  if (!opts.docs.length) queueMicrotask(() => ready());
  return { engine, ready: isReady };
}
export type Engine = ReturnType<typeof startEngine>['engine'];
