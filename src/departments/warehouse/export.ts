// Warehouse Excel export, in the layouts of the team's sheets: Mug SOH, daily on-time shipments,
// weekly shipments per warehouse, On Time Ordering, plus every mug count and shipment entry of the month.
import { api } from '@/api';
import type { ExportColumn, ExportSheet } from '@/excel';
import { addDays, shiftMonth, weekLabel, weekday } from '@/format';
import { weekStart } from '../../../worker/roastery-calc';
import { CATEGORIES, ORDER_TARGET, mugGrid, orderingStatus, shipmentStats, sumShipments, type Count, type MugData, type Ordering, type Shipment, type Warehouse } from './types';

const asDate = (d: string) => new Date(`${d}T00:00:00`);
const PCT = '0%';

export async function warehouseSheets(month: string): Promise<ExportSheet[]> {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const from = weekStart(first);
  const to = addDays(weekStart(last), 6);
  const [mugs, counts, ship, ordering] = await Promise.all([
    api<MugData>('/warehouse/mugs'),
    api<{ counts: Count[] }>(`/warehouse/mugs/counts?from=${first}&to=${last}`),
    api<{ warehouses: Warehouse[]; shipments: Shipment[] }>(`/warehouse/shipments?from=${from}&to=${to}`),
    api<{ ordering: Ordering[] }>(`/warehouse/ordering?from=${first}&to=${last}`),
  ]);

  // ---- Mug SOH, latest counts, with group and grand totals
  const grid = mugGrid(mugs);
  type SohRow = { group: string; name: string; qty: Record<number, number>; total: number; bold?: boolean };
  const soh: SohRow[] = [];
  for (const g of grid.groups) {
    for (const r of g.rows) soh.push({ group: g.label, name: r.mug.name, qty: r.qty, total: r.total });
    soh.push({ group: '', name: g.totalLabel, qty: g.totals, total: g.total, bold: true });
  }
  soh.push({ group: '', name: 'Grand total', qty: grid.grand, total: grid.grandTotal });
  const sohSheet: ExportSheet<SohRow> = {
    name: 'Mug SOH',
    rows: soh,
    columns: [
      { header: 'Group', value: (r) => r.group, width: 14 },
      { header: 'Item', value: (r) => r.name, width: 34 },
      { header: 'Unit', value: (r) => (r.group ? 'Pcs' : ''), width: 6 },
      ...grid.warehouses.map<ExportColumn<SohRow>>((w) => ({
        header: w.last ? `${w.name} (${w.last})` : w.name,
        value: (r) => r.qty[w.id],
        format: '#,##0',
        width: 16,
      })),
      { header: 'Total', value: (r) => r.total, format: '#,##0', width: 12 },
    ],
  };

  // ---- every mug count of the month
  const mugById = new Map(mugs.mugs.map((m) => [m.id, m]));
  const whName = new Map([...mugs.warehouses, ...ship.warehouses].map((w) => [w.id, w.name]));
  const countSheet: ExportSheet<Count> = {
    name: 'Mug counts',
    rows: counts.counts,
    columns: [
      { header: 'Date', value: (c) => asDate(c.date), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Warehouse', value: (c) => whName.get(c.warehouse_id) ?? '', width: 22 },
      { header: 'Group', value: (c) => CATEGORIES.find((x) => x.key === mugById.get(c.mug_id)?.category)?.label ?? '', width: 14 },
      { header: 'Mug', value: (c) => mugById.get(c.mug_id)?.name ?? '', width: 34 },
      { header: 'Quantity', value: (c) => c.quantity, format: '#,##0', width: 11 },
      { header: 'Counted by', value: (c) => c.counted_by, width: 20 },
    ],
  };

  // ---- On-time shipments by day (all warehouses together)
  const inMonth = ship.shipments.filter((s) => s.date >= first && s.date <= last);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  type DayRow = { date: string; orders: number; on_time: number; emergency: number; delayed: number; otif: number | null; reasons: string };
  const dayRows: DayRow[] = days.map((d) => {
    const rows = inMonth.filter((s) => s.date === d);
    const t = sumShipments(rows);
    return { date: d, ...t, ...shipmentStats(t), reasons: [...new Set(rows.map((r) => r.reason).filter(Boolean))].join('; ') };
  });
  const dailySheet: ExportSheet<DayRow> = {
    name: 'On-time shipments',
    rows: dayRows,
    columns: [
      { header: 'Date of delivery', value: (r) => asDate(r.date), format: 'dd-mmm-yyyy', width: 14 },
      { header: 'Day', value: (r) => weekday(r.date), width: 7 },
      { header: 'Total orders', value: (r) => r.orders, format: '#,##0', width: 12 },
      { header: 'Shipped on time', value: (r) => r.on_time, format: '#,##0', width: 14 },
      { header: '%', value: (r) => r.otif, format: PCT, width: 8 },
      { header: 'Not shipped on time', value: (r) => r.delayed, format: '#,##0', width: 16 },
      { header: '%', value: (r) => (r.otif == null ? null : 1 - r.otif), format: PCT, width: 8 },
      { header: 'Emergency', value: (r) => r.emergency, format: '#,##0', width: 11 },
      { header: 'Emergency reasons', value: (r) => r.reasons, width: 40 },
    ],
  };

  // ---- weekly shipments per warehouse (Sunday to Saturday weeks that touch the month)
  type WeekRow = { sunday: string; region: string; name: string; orders: number; on_time: number; emergency: number; delayed: number; otif: number | null; emergency_pct: number | null; reasons: string };
  const weekRows: WeekRow[] = [];
  for (let s = from; s <= last; s = addDays(s, 7)) {
    const end = addDays(s, 6);
    for (const w of ship.warehouses) {
      const rows = ship.shipments.filter((x) => x.warehouse_id === w.id && x.date >= s && x.date <= end);
      const t = sumShipments(rows);
      weekRows.push({ sunday: s, region: w.region, name: w.name, ...t, ...shipmentStats(t), reasons: [...new Set(rows.map((r) => r.reason).filter(Boolean))].join('; ') });
    }
  }
  const weeklySheet: ExportSheet<WeekRow> = {
    name: 'Shipments by warehouse',
    rows: weekRows,
    columns: [
      { header: 'Week', value: (r) => weekLabel(r.sunday, true), width: 14 },
      { header: 'Region', value: (r) => r.region, width: 11 },
      { header: 'Warehouse', value: (r) => r.name, width: 24 },
      { header: 'Week from', value: (r) => asDate(r.sunday), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Week to', value: (r) => asDate(addDays(r.sunday, 6)), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Total orders', value: (r) => r.orders, format: '#,##0', width: 12 },
      { header: 'On time', value: (r) => r.on_time, format: '#,##0', width: 10 },
      { header: 'Emergency', value: (r) => r.emergency, format: '#,##0', width: 11 },
      { header: 'Delayed', value: (r) => r.delayed, format: '#,##0', width: 10 },
      { header: 'OTIF %', value: (r) => r.otif, format: PCT, width: 9 },
      { header: 'Emergency %', value: (r) => r.emergency_pct, format: PCT, width: 12 },
      { header: 'Notes / emergency reason', value: (r) => r.reasons, width: 40 },
    ],
  };

  // ---- every shipment entry of the month
  const entrySheet: ExportSheet<Shipment> = {
    name: 'Shipment entries',
    rows: inMonth,
    columns: [
      { header: 'Date', value: (s) => asDate(s.date), format: 'dd-mmm-yyyy', width: 13 },
      { header: 'Warehouse', value: (s) => whName.get(s.warehouse_id) ?? '', width: 24 },
      { header: 'Total orders', value: (s) => s.orders, format: '#,##0', width: 12 },
      { header: 'On time', value: (s) => s.on_time, format: '#,##0', width: 10 },
      { header: 'Emergency', value: (s) => s.emergency, format: '#,##0', width: 11 },
      { header: 'Reason', value: (s) => s.reason, width: 40 },
      { header: 'Entered by', value: (s) => s.entered_by, width: 20 },
    ],
  };

  // ---- On Time Ordering, one row per day of the month
  const saved = new Map(ordering.ordering.map((o) => [o.date, o]));
  const orderingSheet: ExportSheet<string> = {
    name: 'On time ordering',
    rows: days,
    columns: [
      { header: 'Order system date', value: (d) => asDate(d), format: 'dd-mmm-yyyy', width: 15 },
      { header: 'Day of order', value: (d) => weekday(d), width: 8 },
      { header: 'Delivery date', value: (d) => asDate(addDays(d, 1)), format: 'dd-mmm-yyyy', width: 14 },
      { header: 'Day of delivery', value: (d) => weekday(addDays(d, 1)), width: 9 },
      { header: 'Time of order', value: (d) => saved.get(d)?.order_time ?? '', width: 12 },
      { header: 'Targeted delivery', value: () => ORDER_TARGET, width: 12 },
      { header: '%', value: (d) => orderingStatus(saved.get(d)?.order_time), width: 6 },
      { header: 'Remarks', value: (d) => saved.get(d)?.remarks ?? '', width: 40 },
    ],
  };

  return [sohSheet, countSheet, dailySheet, weeklySheet, entrySheet, orderingSheet];
}
