// Procurement Excel export: the latest Pending PRs and Pending POs with days waiting, the open work per buyer, and
// every supplier meeting.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { byBuyer, category, daysWaiting, toSar, type BuyerRow, type PoRow, type PrRow } from '../../../worker/procurement-calc';
import { NO_BUYER, type Meeting, type ProcurementData } from './types';

const asDate = (d: string) => new Date(`${d}T00:00:00`);

export async function procurementSheets(): Promise<ExportSheet[]> {
  const { pr, po, meetings } = await api<ProcurementData>('/procurement');
  const sheets: ExportSheet[] = [];
  if (pr)
    sheets.push({
      name: `Pending PRs ${pr.date}`,
      rows: pr.rows,
      columns: [
        { header: 'Requisition', value: (r) => r.requisition, width: 13 },
        { header: 'Line', value: (r) => r.line, width: 7 },
        { header: 'Item', value: (r) => r.item, width: 14 },
        { header: 'Line description', value: (r) => r.description, width: 44 },
        { header: 'Requester', value: (r) => r.requester, width: 22 },
        { header: 'Quantity', value: (r) => r.quantity, format: '#,##0.##', width: 13 },
        { header: 'UOM', value: (r) => r.uom, width: 11 },
        { header: 'Deliver to', value: (r) => r.location, width: 28 },
        { header: 'Buyer', value: (r) => r.buyer || NO_BUYER, width: 20 },
        { header: 'Category', value: (r) => category(r.category).join(' / '), width: 44 },
        { header: 'Created', value: (r) => asDate(r.created), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Days waiting', value: (r) => daysWaiting(r.created, pr.date), width: 13 },
      ],
    } satisfies ExportSheet<PrRow>);
  if (po)
    sheets.push({
      name: `Pending POs ${po.date}`,
      rows: po.rows,
      columns: [
        { header: 'Order', value: (r) => r.order_no, width: 11 },
        { header: 'Description', value: (r) => r.description, width: 60 },
        { header: 'Supplier', value: (r) => r.supplier, width: 38 },
        { header: 'Ordered', value: (r) => r.amount, format: '#,##0.00', width: 15 },
        { header: 'Currency', value: (r) => r.currency, width: 10 },
        { header: 'Value in SAR', value: (r) => toSar(r), format: '#,##0.00', width: 15 },
        { header: 'Status', value: (r) => r.status, width: 18 },
        { header: 'Buyer', value: (r) => r.buyer || NO_BUYER, width: 20 },
        { header: 'Requisition', value: (r) => r.requisition, width: 13 },
        { header: 'Created', value: (r) => asDate(r.created), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Days waiting', value: (r) => daysWaiting(r.created, po.date), width: 13 },
      ],
    } satisfies ExportSheet<PoRow>);
  if (pr || po)
    sheets.push({
      name: 'Procurement by buyer',
      rows: byBuyer(pr?.rows ?? [], po?.rows ?? []),
      columns: [
        { header: 'Buyer', value: (r) => r.buyer || NO_BUYER, width: 24 },
        { header: 'Pending PRs', value: (r) => r.prs, width: 13 },
        { header: 'PR lines', value: (r) => r.lines, width: 11 },
        { header: 'Pending POs', value: (r) => r.pos, width: 13 },
        { header: 'PO value in SAR', value: (r) => r.sar, format: '#,##0.00', width: 17 },
      ],
    } satisfies ExportSheet<BuyerRow>);
  if (meetings.length)
    sheets.push({
      name: 'Supplier meetings',
      rows: meetings,
      columns: [
        { header: 'Date', value: (m) => asDate(m.date), format: 'dd-mmm-yyyy', width: 14 },
        { header: 'Supplier', value: (m) => m.supplier, width: 38 },
        { header: 'Discussed', value: (m) => m.notes_text, width: 100 },
        { header: 'Added by', value: (m) => m.created_by_name ?? '', width: 22 },
      ],
    } satisfies ExportSheet<Meeting>);
  return sheets;
}
