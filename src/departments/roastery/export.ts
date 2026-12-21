// Roastery Excel export, in the layouts the team used before (monthly production grid, daily roasted tons,
// stock on hand with days on hand, green bean orders, weekly report).
import { api } from '@/api';
import type { ExportColumn, ExportSheet } from '@/excel';
import { addDays, fmtDay, fmtMonth, shiftMonth, todayLocal, weekLabel, weekday } from '@/format';
import { activitySheet } from '@/activity';
import { defaultTitle, updateRows, type FactoryUpdate } from '../../../worker/factory-update';
import { batchRates, summarise } from '../../../worker/batches-calc';
import { maturingLots, maturingStock, producedAfter } from '../../../worker/maturing';
import { restDays } from '../../../worker/packaging';
import { downtimeHours, duration, jobStatus } from '../../../worker/maintenance';
import { b2bRows } from '../../../worker/b2b';
import { gasHistory, isLow } from '../../../worker/gas';
import { STATUS_LABEL, daysOnHand, latestLevels, tons, utilisation, type DayInfo, type Entry, type Order, type Product, type Production, type Stock, type Week, type WeekReport, type BatchData, type Maturing, type PackingData, type PackMaterialsData, type GreenSample, RESULT_LABEL, type MaintenanceData, type MaintJob, type Downtime, type B2BData, type OvertimeData, type GasData } from './types';

interface GridRow { code: string; old: string; name: string; unit: string; total: number; days: Record<string, number> }

const dayColumns = (days: string[], decimals: number, header: (d: string) => string): ExportColumn<GridRow>[] =>
  days.map((d) => ({
    header: header(d),
    value: (r) => r.days[d] || null,
    format: decimals ? '#,##0.0' : '#,##0',
    width: 8,
  }));


const asDate = (d: string) => new Date(`${d}T00:00:00`);
const ORDER_COLUMNS: ExportColumn<Order>[] = [
  { header: 'Order', value: (o) => o.description, width: 36 },
  { header: 'For', value: (o) => o.group_name ?? '', width: 18 },
  { header: 'Supplier', value: (o) => o.supplier, width: 18 },
  { header: 'Containers', value: (o) => o.containers, format: '#,##0.##', width: 12 },
  { header: 'ETA', value: (o) => (o.eta ? asDate(o.eta) : null), format: 'dd-mmm-yyyy', width: 14 },
  { header: 'Status', value: (o) => STATUS_LABEL[o.status], width: 12 },
  { header: 'Note', value: (o) => o.note, width: 30 },
];

/** Production grid (quantities) and roasted tons per day, laid out like the old monthly template. */
function productionSheets(products: Product[], entries: Entry[], dayInfo: DayInfo[], days: string[], dayHeader: (d: string) => string, label: string): ExportSheet[] {
  // ---- production grid (quantities) and roasted tons per day
  const qty = new Map<number, Record<string, number>>();
  for (const e of entries) {
    const r = qty.get(e.product_id) ?? {};
    r[e.date] = e.quantity;
    qty.set(e.product_id, r);
  }
  const used = products.filter((p) => p.active || qty.has(p.id));
  const gridRows: GridRow[] = used.map((p) => {
    const days = qty.get(p.id) ?? {};
    return { code: p.code, old: p.old_code ?? '', name: p.name, unit: p.unit, total: Object.values(days).reduce((a, b) => a + b, 0), days };
  });
  // Tons to the nearest kg, so sums carry no float noise into Excel.
  const kg3 = (t: number) => Math.round(t * 1000) / 1000;
  const tonRows: GridRow[] = used
    .filter((p) => p.kg_per_unit)
    .map((p) => {
      const days: Record<string, number> = {};
      for (const [d, q] of Object.entries(qty.get(p.id) ?? {})) days[d] = tons(q, p.kg_per_unit);
      return { code: p.code, old: p.old_code ?? '', name: p.name, unit: 't', total: kg3(Object.values(days).reduce((a, b) => a + b, 0)), days };
    });
  const dayTotals: Record<string, number> = {};
  for (const r of tonRows) for (const [d, t] of Object.entries(r.days)) dayTotals[d] = (dayTotals[d] ?? 0) + t;
  for (const d in dayTotals) dayTotals[d] = kg3(dayTotals[d]);
  const offDays = new Set(dayInfo.filter((d) => d.day_off).map((d) => d.date));
  const totalRow: GridRow = {
    code: '',
    old: '',
    name: `Roasted, tons${offDays.size ? ` (days off: ${[...offDays].map(dayHeader).join(', ')})` : ''}`,
    unit: 't',
    total: kg3(Object.values(dayTotals).reduce((a, b) => a + b, 0)),
    days: dayTotals,
  };

  const gridColumns = (decimals: number): ExportColumn<GridRow>[] => [
    { header: 'Code', value: (r) => r.code, width: 14 },
    { header: 'Old code', value: (r) => r.old, width: 12 },
    { header: 'Item', value: (r) => r.name, width: 46 },
    { header: 'Unit', value: (r) => r.unit, width: 7 },
    { header: 'Total', value: (r) => r.total || null, format: decimals ? '#,##0.0' : '#,##0', width: 12 },
    ...dayColumns(days, decimals, dayHeader),
  ];

  return [
    { name: `Production ${label}`, rows: [...gridRows, totalRow], columns: gridColumns(0) },
    { name: `Roasted tons ${label}`, rows: [...tonRows, totalRow], columns: gridColumns(1) },
  ];
}

/** Factory updates dated within [from, to], one row per point, like the slide's bullet list. */
async function updatesSheet(from: string, to: string): Promise<ExportSheet> {
  const { updates } = await api<{ updates: FactoryUpdate[] }>(`/roastery/updates?from=${from}&to=${to}`);
  return {
    name: 'Factory updates',
    rows: updateRows([...updates].reverse()),
    columns: [
      { header: 'Date', value: (x) => new Date(`${x.date}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Title', value: (x) => x.title || defaultTitle(x.date), width: 14 },
      { header: 'Heading', value: (x) => x.section, width: 32 },
      { header: 'Point', value: (x) => (x.level ? `    ${x.point}` : x.point), width: 80 },
      { header: 'Status', value: (x) => x.status, width: 10 },
    ],
  };
}

/** Roasting batches within [from, to]: every batch with its kg per machine and labour hour, each machine's hours by day, and the KPIs. */
async function batchSheets(from: string, to: string): Promise<ExportSheet[]> {
  const d = await api<BatchData>(`/roastery/batches?from=${from}&to=${to}`);
  const name = new Map(d.machines.map((m) => [m.id, m.name]));
  const rate = (x: (typeof d.batches)[number]) => batchRates(x);
  const date = (x: { date: string }) => new Date(`${x.date}T00:00:00`);
  const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  const kg = '#,##0.0';
  const sum = summarise(d.machines, d.machine_days, d.batches);
  const hourRows = d.machine_days.map((x) => ({ ...x, machine: name.get(x.machine_id) ?? '' }));
  const kpiRow = (label: string, k: (typeof sum.machines)[number] | typeof sum.total) => ({ label, ...k });
  return [
    {
      name: 'Roasting batches',
      rows: d.batches,
      columns: [
        { header: 'Date', value: date, format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Machine', value: (x) => name.get(x.machine_id) ?? '', width: 16 },
        { header: 'Batch', value: (x) => x.seq, width: 7 },
        { header: 'Bean', value: (x) => x.bean, width: 32 },
        { header: 'Green kg', value: (x) => x.green_kg, format: kg, width: 11 },
        { header: 'Roasted kg', value: (x) => x.roasted_kg, format: kg, width: 11 },
        { header: 'Loss %', value: (x) => (x.green_kg && x.roasted_kg != null ? r1(((x.green_kg - x.roasted_kg) / x.green_kg) * 100) : null), format: '0.0', width: 9 },
        { header: 'Rejected', value: (x) => (x.rejected ? 'Yes' : ''), width: 9 },
        { header: 'Minutes', value: (x) => rate(x).minutes, format: '0.#', width: 9 },
        { header: 'Staff', value: (x) => rate(x).staff, width: 7 },
        { header: 'Kg per machine hour', value: (x) => r1(rate(x).kg_per_machine_hour), format: '0.0', width: 18 },
        { header: 'Kg per labour hour', value: (x) => r1(rate(x).kg_per_labour_hour), format: '0.0', width: 17 },
        { header: 'Note', value: (x) => x.note, width: 30 },
      ],
    },
    {
      name: 'Machine hours',
      rows: hourRows,
      columns: [
        { header: 'Date', value: date, format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Machine', value: (x) => x.machine, width: 16 },
        { header: 'Planned h', value: (x) => x.planned_hours, format: '0.0', width: 10 },
        { header: 'Running h', value: (x) => x.running_hours, format: '0.0', width: 10 },
        { header: 'Downtime h', value: (x) => x.downtime_hours, format: '0.0', width: 11 },
        { header: 'Downtime reason', value: (x) => x.downtime_reason, width: 30 },
      ],
    },
    {
      name: 'Roasting KPIs',
      rows: [...sum.machines.filter((m) => m.batches || m.running_hours || m.planned_hours || m.downtime_hours).map((m) => kpiRow(m.name, m)), kpiRow('Total', sum.total)],
      columns: [
        { header: 'Machine', value: (x) => x.label, width: 16 },
        { header: 'Batches', value: (x) => x.batches, width: 9 },
        { header: 'Rejected', value: (x) => x.rejected, width: 9 },
        { header: 'Green kg', value: (x) => r1(x.green_kg), format: kg, width: 11 },
        { header: 'Roasted kg', value: (x) => r1(x.roasted_kg), format: kg, width: 11 },
        { header: 'Loss %', value: (x) => r1(x.loss_pct), format: '0.0', width: 9 },
        { header: 'Running h', value: (x) => r1(x.running_hours), format: '0.0', width: 10 },
        { header: 'Downtime h', value: (x) => r1(x.downtime_hours), format: '0.0', width: 11 },
        { header: 'Roasting h', value: (x) => r1(x.batch_hours), format: '0.0', width: 11 },
        { header: 'Labour h', value: (x) => r1(x.labour_hours), format: '0.0', width: 10 },
        { header: 'Kg per machine hour', value: (x) => r1(x.kg_per_machine_hour), format: '0.0', width: 18 },
        { header: 'Kg per labour hour', value: (x) => r1(x.kg_per_labour_hour), format: '0.0', width: 17 },
        { header: 'Capacity used %', value: (x) => r1(x.utilisation_pct), format: '0.0', width: 15 },
        { header: 'Batch fill %', value: (x) => r1(x.fill_pct), format: '0.0', width: 12 },
      ],
    },
  ];
}

/** Packing within [from, to], line by line, and the latest count of each packaging material. */
async function packSheets(from: string, to: string): Promise<ExportSheet[]> {
  const [d, m, { products }] = await Promise.all([
    api<PackingData>(`/roastery/packing?from=${from}&to=${to}`),
    api<PackMaterialsData>('/roastery/pack-materials'),
    api<{ products: Product[] }>('/roastery/products'),
  ]);
  const product = new Map(products.map((p) => [p.id, p]));
  const date = (v: string | null) => (v ? new Date(`${v}T00:00:00`) : null);
  const last = new Map<number, (typeof m.moves)[number]>();
  for (const x of m.moves) if (x.kind === 'count') last.set(x.material_id, x);
  const materials = m.materials.filter((x) => x.active).map((x) => ({ ...x, count: last.get(x.id) ?? null }));
  return [
    {
      name: 'Packing',
      rows: d.lines,
      columns: [
        { header: 'Date', value: (x) => date(x.date), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Code', value: (x) => product.get(x.product_id)?.code ?? '', width: 12 },
        { header: 'Product', value: (x) => product.get(x.product_id)?.name ?? '', width: 40 },
        { header: 'Quantity', value: (x) => x.quantity, format: '#,##0.##', width: 11 },
        { header: 'Unit', value: (x) => product.get(x.product_id)?.unit ?? '', width: 7 },
        { header: 'Kg', value: (x) => { const k = product.get(x.product_id)?.kg_per_unit; return k == null ? null : Math.round(x.quantity * k * 10) / 10; }, format: '#,##0.0', width: 10 },
        { header: 'Roast date', value: (x) => date(x.roast_date), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Rested days', value: (x) => (x.roast_date ? restDays(x.roast_date, x.date) : null), width: 12 },
        { header: 'Note', value: (x) => x.note, width: 30 },
      ],
    },
    {
      name: 'Packaging material',
      rows: materials,
      columns: [
        { header: 'Material', value: (x) => x.name, width: 30 },
        { header: 'Stock', value: (x) => x.count?.quantity ?? null, format: '#,##0.##', width: 12 },
        { header: 'Unit', value: (x) => x.unit, width: 8 },
        { header: 'Counted on', value: (x) => date(x.count?.date ?? null), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Counted by', value: (x) => x.count?.created_by_name ?? '', width: 18 },
        { header: 'Low at', value: (x) => x.low_level, format: '#,##0', width: 9 },
      ],
    },
  ];
}

/** Green bean samples received within [from, to]. */
async function samplesSheet(from: string, to: string): Promise<ExportSheet> {
  const { samples } = await api<{ samples: GreenSample[] }>('/roastery/samples');
  const rows = samples.filter((s) => s.received_date && s.received_date >= from && s.received_date <= to).reverse();
  return {
    name: 'Green bean samples',
    rows,
    columns: [
      { header: 'Received', value: (s) => new Date(`${s.received_date}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Origin', value: (s) => s.origin, width: 32 },
      { header: 'Supplier', value: (s) => s.supplier, width: 20 },
      { header: 'Lot', value: (s) => s.lot, width: 16 },
      { header: 'Process', value: (s) => s.process, width: 18 },
      { header: 'Grade', value: (s) => s.grade, width: 8 },
      { header: 'Bean status', value: (s) => s.bean_status, width: 12 },
      { header: 'Qty g', value: (s) => s.qty_g, format: (s) => (s.qty_g == null || Number.isInteger(s.qty_g) ? '#,##0' : '#,##0.0#'), width: 8 },
      { header: 'Cupping score', value: (s) => s.cupping_score, format: '0.00', width: 13 },
      { header: 'Result', value: (s: GreenSample) => RESULT_LABEL[s.result], width: 13 },
      { header: 'Note', value: (s) => s.note, width: 36 },
    ],
  };
}

/** B2B items: the month's target (required) against completed, what is left and % done. */
async function b2bSheet(month: string): Promise<ExportSheet> {
  const d = await api<B2BData>(`/roastery/b2b?month=${month}`);
  const lines = Object.fromEntries(d.lines.map((l) => [l.product_id, { required: l.required, completed: l.completed }]));
  const whole = (n: number | null) => (n == null || Number.isInteger(n) ? '#,##0' : '#,##0.0#');
  return {
    name: 'B2B',
    rows: b2bRows(d.products, lines),
    columns: [
      { header: 'SKU', value: (r) => r.product.code, width: 14 },
      { header: 'Item', value: (r) => r.product.name, width: 44 },
      { header: 'Unit', value: (r) => r.product.unit, width: 7 },
      { header: 'Required', value: (r) => r.required, format: (r) => whole(r.required), width: 12 },
      { header: 'Completed', value: (r) => r.completed, format: (r) => whole(r.completed), width: 12 },
      { header: 'Left', value: (r) => r.remaining, format: (r) => whole(r.remaining), width: 12 },
      { header: '% done', value: (r) => (r.pct == null ? null : Math.round(r.pct * 10) / 10), format: '0.0', width: 9 },
    ],
  };
}

/** Maintenance jobs planned or ended within [from, to], and downtime that started within it. */
async function maintenanceSheets(from: string, to: string): Promise<ExportSheet[]> {
  const { jobs, downtime } = await api<MaintenanceData>('/roastery/maintenance');
  const today = todayLocal();
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  const asDay = (d: string) => new Date(`${d}T00:00:00`);
  const asTime = (t: string) => new Date(`${t}:00`);
  return [
    {
      name: 'Maintenance jobs',
      rows: jobs.filter((j) => inRange(j.planned_date) || inRange(j.ended_at?.slice(0, 10) ?? null)).reverse(),
      columns: [
        { header: 'Machine', value: (j: MaintJob) => j.machine, width: 18 },
        { header: 'Job', value: (j: MaintJob) => j.job, width: 36 },
        { header: 'Planned', value: (j: MaintJob) => asDay(j.planned_date), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Started', value: (j: MaintJob) => (j.started_at ? asTime(j.started_at) : null), format: 'dd-mmm-yyyy hh:mm', width: 18 },
        { header: 'Ended', value: (j: MaintJob) => (j.ended_at ? asTime(j.ended_at) : null), format: 'dd-mmm-yyyy hh:mm', width: 18 },
        { header: 'Hours', value: (j: MaintJob) => (j.started_at && j.ended_at ? downtimeHours(j.started_at, j.ended_at) : null), format: '0.0', width: 8 },
        { header: 'Took', value: (j: MaintJob) => (j.started_at && j.ended_at ? duration(j.started_at, j.ended_at) : ''), width: 14 },
        { header: 'Status', value: (j: MaintJob) => jobStatus(j.planned_date, j.started_at, j.ended_at, today).label, width: 18 },
        { header: 'Done by', value: (j: MaintJob) => j.done_by, width: 16 },
        { header: 'Note', value: (j: MaintJob) => j.note, width: 36 },
      ],
    },
    {
      name: 'Machine downtime',
      rows: downtime.filter((d) => inRange(d.down_at.slice(0, 10))).reverse(),
      columns: [
        { header: 'Machine', value: (d: Downtime) => d.machine, width: 18 },
        { header: 'Went down', value: (d: Downtime) => asTime(d.down_at), format: 'dd-mmm-yyyy hh:mm', width: 18 },
        { header: 'Back up', value: (d: Downtime) => (d.up_at ? asTime(d.up_at) : 'Still down'), format: 'dd-mmm-yyyy hh:mm', width: 18 },
        { header: 'Hours down', value: (d: Downtime) => (d.up_at ? downtimeHours(d.down_at, d.up_at) : null), format: '0.0', width: 11 },
        { header: 'Reason', value: (d: Downtime) => d.reason, width: 32 },
        { header: 'What fixed it', value: (d: Downtime) => d.fix, width: 32 },
        { header: 'Note', value: (d: Downtime) => d.note, width: 30 },
      ],
    },
  ];
}

/** Overtime lines dated within [from, to]. The API is per month, so a week across two months reads both. */
async function overtimeSheet(from: string, to: string): Promise<ExportSheet> {
  const months = [...new Set([from.slice(0, 7), to.slice(0, 7)])];
  const all = await Promise.all(months.map((m) => api<OvertimeData>(`/roastery/overtime?month=${m}`)));
  const rows = all.flatMap((d) => d.lines).filter((l) => l.date >= from && l.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  return {
    name: 'Overtime',
    rows,
    columns: [
      { header: 'Name', value: (l) => l.name, width: 24 },
      { header: 'Employee ID', value: (l) => l.employee_id, width: 14 },
      { header: 'Date', value: (l) => new Date(`${l.date}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Hours', value: (l) => l.hours, format: (l) => (Number.isInteger(l.hours) ? '0' : '0.0#'), width: 8 },
      { header: 'Reason', value: (l) => l.reason, width: 44 },
    ],
  };
}

/** Gas readings by tank dated within [from, to], with the change since the tank's reading before and whether it was low. */
async function gasSheet(from: string, to: string): Promise<ExportSheet> {
  const { tanks, readings } = await api<GasData>('/roastery/gas');
  const tank = new Map(tanks.map((t) => [t.id, t]));
  const rows = gasHistory(readings).filter((r) => r.date >= from && r.date <= to).reverse();
  const pctFmt = (n: number | null) => (n == null || Number.isInteger(n) ? '0' : '0.0#');
  return {
    name: 'Gas',
    rows,
    columns: [
      { header: 'Date', value: (r) => new Date(`${r.date}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Tank', value: (r) => tank.get(r.tank_id)?.name ?? '', width: 16 },
      { header: 'Gas %', value: (r) => r.pct, format: (r) => pctFmt(r.pct), width: 9 },
      { header: 'Change %', value: (r) => r.change, format: (r) => (r.change == null || Number.isInteger(r.change) ? '+0;-0;0' : '+0.0#;-0.0#;0'), width: 10 },
      { header: 'Low level %', value: (r) => tank.get(r.tank_id)?.low_pct ?? null, format: (r) => pctFmt(tank.get(r.tank_id)?.low_pct ?? null), width: 11 },
      { header: 'Low gas', value: (r) => (isLow(r.pct, tank.get(r.tank_id)?.low_pct) ? 'Yes' : ''), width: 9 },
      { header: 'Note', value: (r) => r.note, width: 36 },
    ],
  };
}

export async function roasterySheets(month: string): Promise<ExportSheet[]> {
  const [{ products }, prod, stock, { orders }, { weeks }, mat] = await Promise.all([
    api<{ products: Product[] }>('/roastery/products'),
    api<Production>(`/roastery/production?month=${month}`),
    api<Stock>('/roastery/stock'),
    api<{ orders: Order[] }>('/roastery/orders'),
    api<{ weeks: Week[] }>(`/roastery/weeks?today=${todayLocal()}&from=2024-04-21`),
    api<Maturing>(`/roastery/maturing?today=${todayLocal()}`),
  ]);
  const label = fmtMonth(month);

  const [prodSheet, tonSheet] = productionSheets(products, prod.entries, prod.day_info, prod.days, (d) => String(Number(d.slice(8))), label);

  // ---- stock on hand
  const latest = latestLevels(stock.levels);
  // Roasted coffee matures 14 days: matured and unmatured as of today, from Production.
  const roastedUnit = new Map(stock.items.flatMap((i) => { const g = stock.groups.find((x) => x.id === i.group_id); return g?.kind === 'roasted' ? [[i.id, g.unit as string] as const] : []; }));
  const lots = maturingLots(mat.products, mat.production, roastedUnit, mat.today);
  interface StockRow { kind: string; group: string; item: string; qty: number | null; unit: string; target: number | null; doh: number | null; date: string; note: string; matured: number | null; unmatured: number | null; next: string }
  const stockRows: StockRow[] = [];
  for (const g of stock.groups) {
    const items = stock.items.filter((i) => i.group_id === g.id && i.active);
    let sum = 0;
    let sumUnmatured = 0;
    for (const i of items) {
      const l = latest.get(i.id)?.now;
      sum += l?.quantity ?? 0;
      const m = g.kind === 'roasted' ? maturingStock(lots.filter((x) => x.item_id === i.id), l, l ? producedAfter(mat.products, mat.production, roastedUnit, i.id, l.date) : 0) : null;
      sumUnmatured += m?.unmatured ?? 0;
      stockRows.push({
        kind: g.kind === 'green' ? 'Green' : 'Roasted', group: g.name, item: i.name, qty: l?.quantity ?? null, unit: g.unit,
        target: null, doh: l ? daysOnHand(l.quantity, g.monthly_target) : null, date: l?.date ?? '', note: i.note,
        matured: m?.matured ?? null, unmatured: m ? m.unmatured : null, next: m?.next ? `${m.next.days_left} d` : '',
      });
    }
    stockRows.push({
      kind: g.kind === 'green' ? 'Green' : 'Roasted', group: g.name, item: `Total ${g.name}`, qty: sum, unit: g.unit,
      target: g.monthly_target, doh: daysOnHand(sum, g.monthly_target), date: '', note: '',
      matured: null, unmatured: g.kind === 'roasted' ? sumUnmatured : null, next: '',
    });
  }

  return [
    prodSheet,
    tonSheet,
    {
      name: 'Stock on hand',
      rows: stockRows,
      columns: [
        { header: 'Type', value: (r) => r.kind, width: 10 },
        { header: 'Group', value: (r) => r.group, width: 18 },
        { header: 'Item', value: (r) => r.item, width: 36 },
        { header: 'Quantity', value: (r) => r.qty, format: '#,##0', width: 12 },
        { header: 'Unit', value: (r) => r.unit, width: 7 },
        { header: 'Target a month', value: (r) => r.target, format: '#,##0', width: 15 },
        { header: 'Days on hand', value: (r) => (r.doh == null ? null : Math.round(r.doh * 10) / 10), format: '0.0', width: 14 },
        { header: 'Counted on', value: (r) => (r.date ? new Date(`${r.date}T00:00:00`) : null), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Matured', value: (r) => r.matured, format: '#,##0', width: 12 },
        { header: 'Unmatured', value: (r) => r.unmatured, format: '#,##0', width: 12 },
        { header: 'Next ready in', value: (r) => r.next, width: 13 },
        { header: 'Note', value: (r) => r.note, width: 34 },
      ],
    },
    {
      name: 'Unmatured coffee',
      rows: lots,
      columns: [
        { header: 'Item', value: (l) => stock.items.find((i) => i.id === l.item_id)?.name ?? '', width: 30 },
        { header: 'Roasted', value: (l) => new Date(`${l.date}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Quantity', value: (l) => l.quantity, format: '#,##0', width: 12 },
        { header: 'Unit', value: (l) => roastedUnit.get(l.item_id) ?? '', width: 7 },
        { header: 'Ready for stores', value: (l) => new Date(`${l.ready_on}T00:00:00`), format: 'dd-mmm-yyyy', width: 16 },
        { header: 'Days left', value: (l) => l.days_left, width: 10 },
      ],
    },
    { name: 'Green bean orders', rows: orders, columns: ORDER_COLUMNS },
    await b2bSheet(month),
    await samplesSheet(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1)),
    ...(await maintenanceSheets(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1))),
    await overtimeSheet(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1)),
    await gasSheet(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1)),
    ...(await batchSheets(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1))),
    ...(await packSheets(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1))),
    await updatesSheet(`${month}-01`, addDays(`${shiftMonth(month, 1)}-01`, -1)),
    {
      name: 'Weekly report',
      rows: weeks,
      columns: [
        { header: 'Week', value: (w: Week) => weekLabel(w.week_start, true), width: 14 },
        { header: 'From', value: (w: Week) => new Date(`${w.week_start}T00:00:00`), format: 'dd-mmm-yyyy', width: 13 },
        { header: 'Output (t)', value: (w: Week) => Math.round(w.output_tons * 100) / 100 || null, format: '#,##0.00', width: 12 },
        { header: 'Weekly tons', value: (w: Week) => w.weekly_tons ?? null, format: '#,##0.00', width: 12 },
        { header: 'Planned tons', value: (w: Week) => w.planned_tons ?? null, format: '#,##0.00', width: 13 },
        { header: 'Utilisation %', value: (w: Week) => { const u = utilisation(w.weekly_tons, w.planned_tons); return u == null ? null : Math.round(u * 10) / 10; }, format: '0.0', width: 13 },
        { header: 'Rejected batches', value: (w: Week) => w.rejected_batches ?? null, width: 16 },
        { header: 'Note', value: (w: Week) => w.note ?? '', width: 30 },
      ],
    },
  ];
}

/** Everything that happened in one week (Sunday to Saturday), as one workbook. */
export async function roasteryWeekSheets(sunday: string): Promise<ExportSheet[]> {
  const [{ products }, r] = await Promise.all([
    api<{ products: Product[] }>('/roastery/products'),
    api<WeekReport>(`/roastery/weeks/${sunday}/report?tz=${-new Date().getTimezoneOffset()}`),
  ]);
  const w = r.week;
  const saturday = addDays(sunday, 6);
  const dayHeader = (d: string) => `${weekday(d).slice(0, 3)} ${Number(d.slice(8))}`;
  const [prodSheet, tonSheet] = productionSheets(products, r.entries, r.day_info, r.days, dayHeader, '');
  prodSheet.name = 'Production';
  tonSheet.name = 'Roasted tons';

  // ---- stock: start of week, end of week, and every count taken in the week
  const groups = new Map(r.stock.groups.map((g) => [g.id, g]));
  const items = new Map(r.stock.items.map((i) => [i.id, i]));
  const before = new Map(r.stock.before.map((l) => [l.item_id, l]));
  const atEnd = new Map(r.stock.at_end.map((l) => [l.item_id, l]));
  const countedThisWeek = new Set(r.stock.counts.map((l) => l.item_id));
  interface StockRow { kind: string; group: string; item: string; unit: string; start: number | null; end: number | null; change: number | null; counted: string; doh: number | null }
  const kind = (g: { kind: string }) => (g.kind === 'green' ? 'Green' : 'Roasted');
  const stockRows: StockRow[] = [];
  for (const g of r.stock.groups) {
    const rows = r.stock.items.filter((i) => i.group_id === g.id && (i.active || countedThisWeek.has(i.id)));
    // A total stays blank, not 0, when nothing in the group was counted by then.
    let start: number | null = null;
    let end: number | null = null;
    // Change only where an item has both counts, so a first count is never read as stock gained.
    let change: number | null = null;
    for (const i of rows) {
      const a = before.get(i.id)?.quantity ?? null;
      const b = atEnd.get(i.id);
      if (a != null) start = (start ?? 0) + a;
      if (b) end = (end ?? 0) + b.quantity;
      const c = a != null && b ? b.quantity - a : null;
      if (c != null) change = (change ?? 0) + c;
      stockRows.push({ kind: kind(g), group: g.name, item: i.name, unit: g.unit, start: a, end: b?.quantity ?? null, change: c, counted: b?.date ?? '', doh: b ? daysOnHand(b.quantity, g.monthly_target) : null });
    }
    stockRows.push({ kind: kind(g), group: g.name, item: `Total ${g.name}`, unit: g.unit, start, end, change, counted: '', doh: end == null ? null : daysOnHand(end, g.monthly_target) });
  }
  const countRows = r.stock.counts.map((l) => {
    const i = items.get(l.item_id);
    const g = i ? groups.get(i.group_id) : undefined;
    return { date: l.date, kind: g ? kind(g) : '', group: g?.name ?? '', item: i?.name ?? '', qty: l.quantity, unit: g?.unit ?? '' };
  });

  // ---- summary, one figure per row
  const offDays = r.day_info.filter((d) => d.day_off).map((d) => d.date);
  const prodDays = new Set(r.entries.filter((e) => e.quantity > 0).map((e) => e.date));
  const u = utilisation(w.weekly_tons, w.planned_tons);
  const diff = w.weekly_tons && w.output_tons ? ((w.output_tons - w.weekly_tons) / w.weekly_tons) * 100 : null;
  const round = (n: number | null | undefined, d: number) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);
  const countDates = [...new Set(r.stock.counts.map((l) => l.date))];
  const dayNotes = r.day_info.filter((d) => d.note).map((d) => `${dayHeader(d.date)}: ${d.note}`);
  const summary: { item: string; value: string | number | Date | null; format?: string }[] = [
    { item: 'Week', value: weekLabel(sunday, true) },
    { item: 'From (Sunday)', value: asDate(sunday), format: 'dd-mmm-yyyy' },
    { item: 'To (Saturday)', value: asDate(saturday), format: 'dd-mmm-yyyy' },
    { item: 'Output from daily production (t)', value: round(w.output_tons, 3), format: '#,##0.000' },
    { item: 'Weekly tons, as reported', value: w.weekly_tons ?? null, format: '#,##0.00' },
    { item: 'Difference, output vs weekly tons (%)', value: round(diff, 1), format: '0.0' },
    { item: 'Planned tons', value: w.planned_tons ?? null, format: '#,##0.00' },
    { item: 'Utilisation (%)', value: round(u, 1), format: '0.0' },
    { item: 'Rejected batches', value: w.rejected_batches ?? null },
    { item: 'Production days', value: prodDays.size },
    { item: 'Days off', value: offDays.length ? offDays.map(dayHeader).join(', ') : 'None' },
    { item: 'Day notes', value: dayNotes.join('; ') || 'None' },
    { item: 'Stock counts taken', value: countDates.length ? countDates.map(dayHeader).join(', ') : 'None' },
    { item: 'Green bean orders due', value: r.orders.length },
    { item: 'Changes in the activity log', value: r.activity.length },
    { item: 'Weekly note', value: w.note || '' },
  ];

  return [
    {
      name: 'Summary',
      rows: summary,
      columns: [
        { header: 'Item', value: (x) => x.item, width: 38 },
        { header: 'Value', value: (x) => x.value, format: (x) => x.format, width: 40 },
      ],
    },
    prodSheet,
    tonSheet,
    {
      name: 'Stock',
      rows: stockRows,
      columns: [
        { header: 'Type', value: (x) => x.kind, width: 10 },
        { header: 'Group', value: (x) => x.group, width: 18 },
        { header: 'Item', value: (x) => x.item, width: 36 },
        { header: 'Start of week', value: (x) => x.start, format: '#,##0', width: 14 },
        { header: 'End of week', value: (x) => x.end, format: '#,##0', width: 14 },
        { header: 'Change', value: (x) => x.change, format: '+#,##0;-#,##0;0', width: 12 },
        { header: 'Unit', value: (x) => x.unit, width: 7 },
        { header: 'Days on hand at end', value: (x) => round(x.doh, 1), format: '0.0', width: 18 },
        { header: 'Last counted', value: (x) => (x.counted ? asDate(x.counted) : null), format: 'dd-mmm-yyyy', width: 14 },
      ] as ExportColumn<StockRow>[],
    },
    {
      name: 'Stock counts',
      rows: countRows,
      columns: [
        { header: 'Date', value: (x) => asDate(x.date), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Type', value: (x) => x.kind, width: 10 },
        { header: 'Group', value: (x) => x.group, width: 18 },
        { header: 'Item', value: (x) => x.item, width: 36 },
        { header: 'Quantity', value: (x) => x.qty, format: '#,##0', width: 12 },
        { header: 'Unit', value: (x) => x.unit, width: 7 },
      ],
    },
    { name: 'Orders due', rows: r.orders, columns: ORDER_COLUMNS },
    await samplesSheet(sunday, saturday),
    ...(await maintenanceSheets(sunday, saturday)),
    await overtimeSheet(sunday, saturday),
    await gasSheet(sunday, saturday),
    ...(await batchSheets(sunday, saturday)),
    ...(await packSheets(sunday, saturday)),
    await updatesSheet(sunday, saturday),
    activitySheet(r.activity),
  ];
}

/** File title for a week's export: "Roastery Week 51 2026 (13 Dec - 19 Dec)". Plain hyphen: browsers drop file names with an en dash. */
export const weekExportTitle = (sunday: string) => `Roastery ${weekLabel(sunday, true)} (${fmtDay(sunday)} - ${fmtDay(addDays(sunday, 6))})`;
