// Shared by every Warehouse API module: who may use it, the activity log, and input checks.
import type { Next } from 'hono';
import { audit, fail, requireAuth, type Ctx } from '../lib';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v));
export const isMonth = (v: unknown): v is string => typeof v === 'string' && MONTH.test(v);
export const date = (v: unknown, field = 'Date') => (isDate(v) ? v : fail(400, `${field} must be YYYY-MM-DD.`));
export const month = (v: unknown, field = 'Month') => (isMonth(v) ? v : fail(400, `${field} must be YYYY-MM.`));
export const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** A number or null (blank). Rejects anything that is not a finite number within ±1e12. */
export const num = (v: unknown, field: string, { min = -1e12, max = 1e12 } = {}): number | null => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) fail(400, `${field} must be a number${min === 0 ? ' of 0 or more' : ''}.`);
  return n;
};

/** Admin, or the manager of the Warehouse department. Sets deptId for the activity log. */
export const warehouseOnly = [
  requireAuth,
  async (c: Ctx, next: Next) => {
    const dept = await c.env.DB.prepare("SELECT id FROM departments WHERE slug = 'warehouse'").first<{ id: number }>();
    const u = c.get('user');
    if (!dept || (u.role !== 'admin' && u.department_id !== dept.id)) return fail(404, 'Not found.');
    c.set('deptId', dept.id);
    await next();
  },
] as const;

/** Write one entry to audit_log for the Warehouse department. Every data change calls this. */
export const log = (c: Ctx, action: string, entity: string, id: number | null, details?: unknown) =>
  audit(c, action, entity, id, c.get('deptId'), details);
