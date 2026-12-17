// B2B export for the year of the chosen month, in the layout of the 'B2B' sheet (by product and by customer: qty and
// net sales Jan..Dec, totals, % of total, with VAT) and the 'B2B Sales' sheet (customer x product qty lines),
// plus the customer and product lists.
import { api } from '@/api';
import type { ExportColumn, ExportSheet } from '@/excel';
import { MONTHS, lineTable, yearTable, type B2BData, type Customer, type Product } from './types';

const QTY = '#,##0';
const SAR = '#,##0.00';
const PCT = '0.0%';

export async function sheets(month: string): Promise<ExportSheet[]> {
  const year = month.slice(0, 4);
  const d = await api<B2BData>(`/warehouse/b2b?year=${year}`);

  // ---- the 'B2B' sheet's two blocks, each with its Grand Total row
  type Row = { name: string; extra: string; qty: (number | null)[]; sales: (number | null)[]; qty_total: number; sales_total: number; qty_share: number | null; sales_share: number | null; with_vat: number };
  function block(kind: 'customer' | 'product'): Row[] {
    const t = kind === 'customer' ? yearTable<Customer>(d.customers, d.customer_months, year) : yearTable<Product>(d.products, d.product_months, year);
    const rows: Row[] = t.rows.map((r) => ({
      name: r.item.name + (r.item.active ? '' : ' (removed)'),
      extra: kind === 'customer' ? r.item.erp_name : (r.item as Product).category,
      qty: r.qty,
      sales: r.sales,
      qty_total: r.qty_total,
      sales_total: r.sales_total,
      qty_share: r.qty_share,
      sales_share: r.sales_share,
      with_vat: r.with_vat,
    }));
    const s = t.totals;
    rows.push({ name: 'Grand Total', extra: '', qty: s.qty, sales: s.sales, qty_total: s.qty_total, sales_total: s.sales_total, qty_share: s.qty_total ? 1 : null, sales_share: s.sales_total ? 1 : null, with_vat: s.with_vat });
    return rows;
  }
  const cols = (first: string, extra: string, vat: boolean): ExportColumn<Row>[] => [
    { header: first, value: (r) => r.name, width: 44 },
    { header: extra, value: (r) => r.extra, width: 28 },
    ...MONTHS.map<ExportColumn<Row>>((m, i) => ({ header: `Qty ${m}`, value: (r) => r.qty[i], format: QTY, width: 10 })),
    { header: 'Total qty', value: (r) => r.qty_total, format: QTY, width: 12 },
    { header: '% of total qty', value: (r) => r.qty_share, format: PCT, width: 12 },
    ...MONTHS.map<ExportColumn<Row>>((m, i) => ({ header: `Net sales ${m}`, value: (r) => r.sales[i], format: SAR, width: 15 })),
    { header: 'Total sales', value: (r) => r.sales_total, format: SAR, width: 16 },
    { header: '% of total', value: (r) => r.sales_share, format: PCT, width: 10 },
    ...(vat ? [{ header: 'With VAT', value: (r: Row) => r.with_vat, format: SAR, width: 16 }] : []),
  ];
  const byProduct: ExportSheet<Row> = { name: `B2B by product ${year}`, rows: block('product'), columns: cols('Product', 'Category', false) };
  const byCustomer: ExportSheet<Row> = { name: `B2B by customer ${year}`, rows: block('customer'), columns: cols('Customer', 'ERP name', true) };

  // ---- the 'B2B Sales' sheet, sorted by Total QTY like the sheet, with its Grand Total row
  const lt = lineTable(d.lines, d.line_months, year);
  const cust = new Map(d.customers.map((c) => [c.id, c]));
  const prod = new Map(d.products.map((p) => [p.id, p]));
  type LRow = { customer: string; category: string; product: string; qty: (number | null)[]; qty_total: number; total_sales: number | null; through: string; pct_customer: number | null; pct_grand: number | null };
  const lines: LRow[] = lt.rows.map((r) => ({
    customer: cust.get(r.line.customer_id)?.name ?? '',
    category: prod.get(r.line.product_id)?.category ?? '',
    product: prod.get(r.line.product_id)?.name ?? '',
    qty: r.qty,
    qty_total: r.qty_total,
    total_sales: r.line.total_sales,
    through: r.line.sales_through ?? '',
    pct_customer: r.pct_customer,
    pct_grand: r.pct_grand,
  }));
  lines.push({ customer: 'Grand Total', category: '', product: '', qty: lt.totals.qty, qty_total: lt.totals.qty_total, total_sales: lt.totals.total_sales, through: '', pct_customer: null, pct_grand: lt.totals.qty_total ? 1 : null });
  const lineSheet: ExportSheet<LRow> = {
    name: `B2B Sales ${year}`,
    rows: lines,
    columns: [
      { header: 'Customer', value: (r) => r.customer, width: 40 },
      { header: 'Category', value: (r) => r.category, width: 26 },
      { header: 'Product', value: (r) => r.product, width: 44 },
      ...MONTHS.map<ExportColumn<LRow>>((m, i) => ({ header: m, value: (r) => r.qty[i], format: QTY, width: 9 })),
      { header: 'Total QTY', value: (r) => r.qty_total, format: QTY, width: 11 },
      { header: 'Total Net Sales', value: (r) => r.total_sales, format: SAR, width: 16 },
      { header: 'Net sales up to', value: (r) => (r.through ? new Date(`${r.through}T00:00:00`) : ''), format: 'dd-mmm-yyyy', width: 14 },
      { header: '% of Customer', value: (r) => r.pct_customer, format: PCT, width: 12 },
      { header: '% of Grand Total', value: (r) => r.pct_grand, format: PCT, width: 13 },
    ],
  };

  // ---- reference lists
  const customerSheet: ExportSheet<Customer> = {
    name: 'B2B customers',
    rows: d.customers,
    columns: [
      { header: 'Customer', value: (c) => c.name, width: 44 },
      { header: 'ERP name', value: (c) => c.erp_name, width: 50 },
      { header: 'Active', value: (c) => (c.active ? 'Yes' : 'No'), width: 8 },
    ],
  };
  const productSheet: ExportSheet<Product> = {
    name: 'B2B products',
    rows: d.products,
    columns: [
      { header: 'Product', value: (p) => p.name, width: 44 },
      { header: 'ERP name', value: (p) => p.erp_name, width: 60 },
      { header: 'Category', value: (p) => p.category, width: 26 },
      { header: 'Active', value: (p) => (p.active ? 'Yes' : 'No'), width: 8 },
    ],
  };
  return [byProduct, byCustomer, lineSheet, customerSheet, productSheet];
}
