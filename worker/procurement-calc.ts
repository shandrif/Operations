// Procurement rules, shared by the API and the screens: reading Oracle's weekly Pending PRs and Pending POs exports,
// days waiting, SAR totals and the figures on the dashboard.

export type ReportKind = 'pr' | 'po';
export interface PoRow {
  order_no: string;
  description: string;
  supplier: string;
  amount: number;
  currency: string;
  status: string;
  created: string;
  buyer: string;
  /** The requisition number, or "Multiple" when the order covers several. */
  requisition: string;
}
export interface PrRow {
  requisition: string;
  line: number;
  item: string;
  description: string;
  requester: string;
  quantity: number;
  uom: string;
  currency: string;
  location: string;
  /** Empty when no buyer is assigned yet. */
  buyer: string;
  category: string;
  created: string;
}
export type Report = { kind: 'po'; rows: PoRow[] } | { kind: 'pr'; rows: PrRow[] };

export const REPORT_NAME: Record<ReportKind, string> = { pr: 'Pending PRs', po: 'Pending POs' };

// ---------- reading a report ----------

type Type = 'text' | 'number' | 'date';
/** Field, heading in Oracle's export, type, and whether the cell must be filled in. */
type Column = [field: string, heading: string, type: Type, required?: boolean];
const COLUMNS: Record<ReportKind, Column[]> = {
  po: [
    ['order_no', 'Order', 'text', true],
    ['description', 'Description', 'text'],
    ['supplier', 'Supplier', 'text'],
    ['amount', 'Ordered', 'number', true],
    ['currency', 'Currency', 'text', true],
    ['status', 'Status', 'text'],
    ['created', 'Creation Date', 'date', true],
    ['buyer', 'Buyer', 'text'],
    ['requisition', 'Requisition', 'text'],
  ],
  pr: [
    ['requisition', 'Requisition', 'text', true],
    ['line', 'Line', 'number', true],
    ['item', 'Item', 'text'],
    ['description', 'Line Description', 'text'],
    ['requester', 'Requester', 'text'],
    ['quantity', 'Quantity', 'number', true],
    ['uom', 'UOM', 'text'],
    ['currency', 'Currency', 'text'],
    ['location', 'Deliver-to Location', 'text'],
    ['buyer', 'Buyer', 'text'],
    ['category', 'Category Name', 'text'],
    ['created', 'Creation Date', 'date', true],
  ],
};

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const key = (v: unknown) => clean(v).toLowerCase();

/** A real calendar date as YYYY-MM-DD, or null. */
function iso(y: number, m: number, d: number) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
const isoOf = (s: string) => {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m && iso(+m[1], +m[2], +m[3]);
};

/** Reads the cells of an uploaded export. Throws with a message for the user when the file cannot be read in full. */
export function parseReport(cells: string[][]): Report {
  // The heading row: an order export has "Order", a requisition export has "Requisition" and "Line".
  const at = cells.slice(0, 20).findIndex((r) => {
    const h = r.map(key);
    return h.includes('creation date') && (h.includes('order') || (h.includes('requisition') && h.includes('line')));
  });
  if (at < 0) throw new Error('This is not a Pending PRs or Pending POs export: its column headings were not found.');
  const heads = cells[at].map(key);
  const kind: ReportKind = heads.includes('order') ? 'po' : 'pr';
  const cols = COLUMNS[kind].map((c) => ({ field: c[0], heading: c[1], type: c[2], required: !!c[3], i: heads.indexOf(key(c[1])) }));
  const missing = cols.filter((c) => c.i < 0).map((c) => c.heading);
  if (missing.length) throw new Error(`The ${REPORT_NAME[kind]} file is missing: ${missing.join(', ')}.`);

  const problems: string[] = [];
  const seen = new Set<string>();
  const rows: Record<string, string | number>[] = [];
  cells.slice(at + 1).forEach((r, n) => {
    if (!r.some((v) => clean(v))) return;
    const rowNo = at + 2 + n;
    const row: Record<string, string | number> = {};
    for (const c of cols) {
      const text = clean(r[c.i]);
      const bad = () => problems.push(`Row ${rowNo}: ${c.heading} ${text ? `"${text}" could not be read` : 'is empty'}`);
      if (!text) {
        if (c.required) bad();
        row[c.field] = '';
      } else if (c.type === 'number') {
        const v = Number(text.replace(/,/g, ''));
        if (!Number.isFinite(v)) bad();
        row[c.field] = v;
      } else if (c.type === 'date') {
        const d = isoOf(text);
        if (!d) bad();
        row[c.field] = d ?? '';
      } else row[c.field] = text;
    }
    if (kind === 'po') {
      const no = String(row.order_no);
      if (no && seen.has(no)) problems.push(`Row ${rowNo}: ${no} is in the file twice`);
      seen.add(no);
    }
    rows.push(row);
  });
  if (problems.length) throw new Error(`${problems.slice(0, 5).join('. ')}${problems.length > 5 ? `. And ${problems.length - 5} more` : ''}.`);
  return { kind, rows } as unknown as Report;
}

/** The report's date from its file name, day first ("Pending_POs_20-12-2026.xlsx"), or null. */
export function reportDate(fileName: string): string | null {
  const y = fileName.match(/(?<!\d)(\d{4})[-_. ](\d{1,2})[-_. ](\d{1,2})(?!\d)/);
  if (y) return iso(+y[1], +y[2], +y[3]);
  const d = fileName.match(/(?<!\d)(\d{1,2})[-_. ](\d{1,2})[-_. ](\d{4})(?!\d)/);
  return d && iso(+d[3], +d[2], +d[1]);
}

// ---------- figures ----------

/** SAR for one unit. The riyal and the dirham are both pegged to the dollar, so these do not move. */
const SAR: Record<string, number> = { SAR: 1, USD: 3.75, AED: 3.75 / 3.6725 };

/** An order's value in SAR, or null for a currency without a fixed rate. */
export const toSar = (r: { amount: number; currency: string }) => (r.currency in SAR ? r.amount * SAR[r.currency] : null);

/** Order values added up in SAR, and what could not be converted by currency. */
export function sarTotal(rows: Pick<PoRow, 'amount' | 'currency'>[]) {
  let sar = 0;
  const other = new Map<string, number>();
  for (const r of rows) {
    const v = toSar(r);
    if (v == null) other.set(r.currency, (other.get(r.currency) ?? 0) + r.amount);
    else sar += v;
  }
  return { sar, other: [...other].map(([currency, amount]) => ({ currency, amount })) };
}

/** Days from creation to the report's date. */
export const daysWaiting = (created: string, asOf: string) => Math.max(0, Math.round((Date.parse(asOf) - Date.parse(created)) / 86_400_000));

export const AGE_BANDS = ['0–7', '8–30', '31–60', '61–90', 'Over 90'];
const BAND_ENDS = [7, 30, 60, 90, Infinity];

/** How many documents fall in each band of AGE_BANDS; the lines of one document count once. */
export function ageBands(rows: { id: string; created: string }[], asOf: string): number[] {
  const out = BAND_ENDS.map(() => 0);
  for (const created of new Map(rows.map((r) => [r.id, r.created])).values()) {
    const days = daysWaiting(created, asOf);
    out[BAND_ENDS.findIndex((end) => days <= end)]++;
  }
  return out;
}

export interface BuyerRow { buyer: string; prs: number; lines: number; pos: number; sar: number }

/** Open work per buyer: requisitions, their lines, orders and order value. Lines with no buyer come first, then the busiest. */
export function byBuyer(prs: PrRow[], pos: PoRow[]): BuyerRow[] {
  return [...new Set([...prs, ...pos].map((r) => r.buyer))]
    .map((buyer) => {
      const p = prs.filter((r) => r.buyer === buyer);
      const o = pos.filter((r) => r.buyer === buyer);
      return { buyer, prs: new Set(p.map((r) => r.requisition)).size, lines: p.length, pos: o.length, sar: sarTotal(o).sar };
    })
    .sort((a, b) => +!!a.buyer - +!!b.buyer || b.prs + b.pos - (a.prs + a.pos) || a.buyer.localeCompare(b.buyer));
}

/** New and cleared documents between two reports. */
export function changes(now: string[], before: string[]) {
  const a = new Set(now);
  const b = new Set(before);
  return { added: [...a].filter((x) => !b.has(x)).length, cleared: [...b].filter((x) => !a.has(x)).length };
}

/** Oracle's category path in words: "Raw_Material.Dairy_products.Milk_" is Raw Material, Dairy products, Milk. */
export const category = (name: string) => name.split('.').map((p) => clean(p.replace(/_/g, ' '))).filter(Boolean);
