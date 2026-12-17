import type { BranchLike } from '../../../../worker/wh/branches-calc';

export {
  REGIONS,
  STATUSES,
  aliasList,
  cleanPhone,
  filterBranches,
  regionCounts,
  type BranchFilter,
  type Region,
  type Status,
} from '../../../../worker/wh/branches-calc';

export interface Branch extends BranchLike {
  rom_phone: string;
  rom_email: string;
  closed_on: string | null;
  note: string;
  sort_order: number;
  updated_at: string;
}
export interface BranchData {
  branches: Branch[];
}

/** '+966590401973' -> '+966 59 040 1973' for reading; stored and dialled without spaces. */
export const showPhone = (p: string) => (/^\+9665\d{8}$/.test(p) ? `+966 ${p.slice(4, 6)} ${p.slice(6, 9)} ${p.slice(9)}` : p);
