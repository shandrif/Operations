// Branch master: the shared list behind the workbook's 'No. of Branches', 'Branch & Area Management' and hidden
// 'Sheet1'. Only the branch details are stored; the counts per region and the grand total are worked out here.

/** Regions as 'No. of Branches' names them, in its order. */
export const REGIONS = ['Riyadh', 'Eastern', 'Western', 'North', 'South'] as const;
export type Region = (typeof REGIONS)[number];
export const STATUSES = [
  { key: 'open', label: 'Open' },
  { key: 'closed', label: 'Closed' },
] as const;
export type Status = (typeof STATUSES)[number]['key'];

export interface BranchLike {
  id: number;
  name: string;
  region: Region;
  city: string;
  area_manager: string;
  rom_name: string;
  status: Status;
  aliases: string[];
}

/** One spelling for matching: upper case, '( CLOSED )' dropped, anything but letters and digits made a single space. */
export const normName = (s: string) =>
  s
    .toUpperCase()
    .replace(/\(\s*CLOSED\s*\)/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

/**
 * Open branches per region and the grand total: B59, B67, B96, B107, B118 (=COUNTA of each block) and
 * B119 (=SUM of the five). Closed branches are counted apart; the sheet had no status, so it counted every name.
 */
export function regionCounts(list: Pick<BranchLike, 'region' | 'status'>[]) {
  const rows = REGIONS.map((region) => {
    const inRegion = list.filter((b) => b.region === region);
    const closed = inRegion.filter((b) => b.status === 'closed').length;
    return { region, open: inRegion.length - closed, closed };
  });
  return { rows, total: rows.reduce((s, r) => s + r.open, 0), closed: rows.reduce((s, r) => s + r.closed, 0) };
}

export interface BranchFilter {
  q?: string;
  region?: Region | '';
  area_manager?: string;
  status?: Status | '';
}

/** The table's search and filters. Its length is the sheet's SUBTOTAL(103, ...) count of visible rows. */
export function filterBranches<T extends BranchLike>(list: T[], f: BranchFilter): T[] {
  const q = normName(f.q ?? '');
  return list.filter(
    (b) =>
      (!f.region || b.region === f.region) &&
      (!f.area_manager || b.area_manager === f.area_manager) &&
      (!f.status || b.status === f.status) &&
      (!q || [b.name, ...b.aliases, b.city, b.area_manager, b.rom_name].some((s) => normName(s).includes(q))),
  );
}

/**
 * A phone number in one form. The sheet types Saudi mobiles as '590401973' or '+966 559090872'; both become
 * '+966590401973'. Blank stays blank; anything that is not a phone number gives null.
 */
export function cleanPhone(v: string): string | null {
  const s = v.trim();
  if (!s) return '';
  if (!/^\+?[\d\s\-()]+$/.test(s)) return null;
  const d = s.replace(/\D/g, '');
  if (s.startsWith('+')) return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  if (/^05\d{8}$/.test(d)) return `+966${d.slice(1)}`;
  if (/^5\d{8}$/.test(d)) return `+966${d}`;
  if (/^9665\d{8}$/.test(d)) return `+${d}`;
  return null;
}

/** Other spellings of a branch, from a comma or line separated text or a list; repeats and the name itself dropped. */
export function aliasList(v: string | string[], name: string): string[] {
  const parts = (Array.isArray(v) ? v : v.split(/[,\n]/)).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const seen = new Set([normName(name)]);
  return parts.filter((p) => {
    const k = normName(p);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** The name of another branch that already uses this name or one of these aliases, or null. */
export function findClash(list: Pick<BranchLike, 'id' | 'name' | 'aliases'>[], name: string, aliases: string[], exceptId: number) {
  const mine = new Set([name, ...aliases].map(normName));
  for (const b of list) {
    if (b.id === exceptId) continue;
    if ([b.name, ...b.aliases].some((s) => mine.has(normName(s)))) return b.name;
  }
  return null;
}
