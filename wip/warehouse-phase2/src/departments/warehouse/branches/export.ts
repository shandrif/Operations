// Branches export, in the layout of the workbook's two branch sheets: 'No. of Branches' (names in region blocks, each
// closed by its total, then the grand total) and 'Branch & Area Management' (one row per branch with its area manager
// and ROM, and the count). The list is reference data, so the month chosen in the dialog does not change it.
import { api } from '@/api';
import type { ExportSheet } from '@/excel';
import { REGIONS, regionCounts, showPhone, type BranchData } from './types';

export async function sheets(_month: string): Promise<ExportSheet[]> {
  const { branches } = await api<BranchData>('/warehouse/branches');
  const counts = regionCounts(branches);

  type C = { name: string; count: number | null; city?: string; status?: string; total?: boolean };
  const crows: C[] = [];
  for (const region of REGIONS) {
    for (const b of branches.filter((x) => x.region === region && x.status === 'open')) crows.push({ name: b.name, count: null, city: b.city });
    crows.push({ name: `Total ${region}`, count: counts.rows.find((r) => r.region === region)!.open, total: true });
  }
  crows.push({ name: 'Grand Total', count: counts.total, total: true });
  const closed = branches.filter((b) => b.status === 'closed');
  if (closed.length) {
    for (const b of closed) crows.push({ name: b.name, count: null, city: b.city, status: `Closed${b.closed_on ? ` ${b.closed_on}` : ''}` });
    crows.push({ name: 'Total closed (not counted above)', count: counts.closed, total: true });
  }
  const countSheet: ExportSheet<C> = {
    name: 'No. of Branches',
    rows: crows,
    columns: [
      { header: 'Branch', value: (r) => r.name, width: 36 },
      { header: 'No. of Branches', value: (r) => r.count, format: '0', width: 16 },
      { header: 'City', value: (r) => r.city ?? '', width: 14 },
      { header: 'Status', value: (r) => r.status ?? '', width: 18 },
    ],
  };

  type A = { region: string; name: string; am: string; rom: string; phone: string; email: string; city: string; status: string; aliases: string; note: string };
  const arows: A[] = branches.map((b) => ({
    region: b.region,
    name: b.name,
    am: b.area_manager,
    rom: b.rom_name,
    phone: showPhone(b.rom_phone),
    email: b.rom_email,
    city: b.city,
    status: b.status === 'closed' ? `Closed${b.closed_on ? ` ${b.closed_on}` : ''}` : 'Open',
    aliases: b.aliases.join(', '),
    note: b.note,
  }));
  arows.push({ region: `${branches.length} branches`, name: `${counts.total} open`, am: '', rom: '', phone: '', email: '', city: '', status: `${counts.closed} closed`, aliases: '', note: '' });
  const areaSheet: ExportSheet<A> = {
    name: 'Branch & Area Management',
    rows: arows,
    columns: [
      { header: 'Region', value: (r) => r.region, width: 14 },
      { header: 'Branch', value: (r) => r.name, width: 32 },
      { header: 'Area Manager', value: (r) => r.am, width: 24 },
      { header: 'ROM', value: (r) => r.rom, width: 22 },
      { header: 'ROM phone', value: (r) => r.phone, width: 18 },
      { header: 'ROM email', value: (r) => r.email, width: 28 },
      { header: 'City', value: (r) => r.city, width: 12 },
      { header: 'Status', value: (r) => r.status, width: 18 },
      { header: 'Other spellings', value: (r) => r.aliases, width: 40 },
      { header: 'Note', value: (r) => r.note, width: 40 },
    ],
  };
  return [countSheet, areaSheet];
}
