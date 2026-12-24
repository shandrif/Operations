// What a staff account may open. Staff belong to the Roastery and see only the tabs the admin ticked for them.

/** Roastery tabs that can be given to staff, in tab order. The dashboard shows every tab's figures, so it is not one. */
export const SECTIONS = ['production', 'b2b', 'batches', 'stock', 'maturing', 'packaging', 'pack-stock', 'orders', 'samples', 'maintenance', 'overtime', 'gas', 'weekly', 'updates', 'products'];

/** Per API route: the tabs that change it, and the other tabs that only read it. A route missing here is closed to staff. */
const ROUTES = new Map<string, { edit: string[]; read?: string[] }>([
  ['products', { edit: ['products'], read: ['production', 'packaging', 'pack-stock', 'weekly'] }],
  ['production', { edit: ['production'] }],
  ['stock', { edit: ['stock'], read: ['maturing', 'orders', 'products'] }],
  ['maturing', { edit: [], read: ['stock', 'maturing'] }],
  ['orders', { edit: ['orders'] }],
  ['weeks', { edit: ['weekly'] }],
  ['updates', { edit: ['updates'] }],
  ['machines', { edit: ['maintenance'] }],
  ['maintenance', { edit: ['maintenance'] }],
  ['maint-jobs', { edit: ['maintenance'] }],
  ['downtime', { edit: ['maintenance'] }],
  ['roast-sheets', { edit: ['batches'] }],
  ['packing', { edit: ['packaging'] }],
  ['pack-materials', { edit: ['pack-stock'] }],
  ['samples', { edit: ['samples'] }],
  ['b2b', { edit: ['b2b'] }],
  ['overtime', { edit: ['overtime'] }],
  ['gas', { edit: ['gas'] }],
  ['gas-tanks', { edit: ['gas'] }],
]);

/** May staff with these tabs make this request? path is the full one, /api/roastery/<route>/… */
export function staffMay(sections: string[], method: string, path: string) {
  const rule = ROUTES.get(path.split('/')[3] ?? '');
  if (!rule) return false;
  const allowed = method === 'GET' || method === 'HEAD' ? [...rule.edit, ...(rule.read ?? [])] : rule.edit;
  return allowed.some((s) => sections.includes(s));
}

/** The admin's choice of tabs, or null if it is empty or holds an unknown tab. */
export function cleanSections(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.length || v.some((s) => !SECTIONS.includes(s))) return null;
  return SECTIONS.filter((s) => v.includes(s));
}
