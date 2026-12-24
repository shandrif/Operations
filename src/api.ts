export interface User {
  id: number;
  email: string;
  name: string;
  role: 'admin' | 'manager';
  department_id: number | null;
  /** The tabs a staff account may open; null for admins and managers, who are not limited. */
  sections: string[] | null;
  active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  department_name?: string | null;
  notify: { weekly: boolean; low_stock: boolean; orders: boolean; wh_alerts: boolean };
}

export interface Department {
  id: number;
  slug: string;
  name: string;
  description: string;
  active: number;
  created_at: string;
  manager_id?: number | null;
  manager_name?: string | null;
  manager_email?: string | null;
}

export interface AuditEntry {
  id: number;
  at: string;
  action: string;
  entity: string;
  entity_id: number | null;
  details: string | null;
  department_id: number | null;
  user_name: string | null;
  user_email: string | null;
  department_name: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  // fetch itself only fails when no answer came back: offline, or the connection dropped.
  const res = await fetch(`/api${path}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
    credentials: 'same-origin',
  }).catch(() => {
    throw new ApiError(0, 'No connection to the server. Check your internet and try again.');
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

/** D1 stores UTC as "YYYY-MM-DD HH:MM:SS"; show it in the user's local time. */
export function parseUtc(s: string | null | undefined) {
  return s ? new Date(s.replace(' ', 'T') + 'Z') : null;
}
export function fmtDateTime(s: string | null | undefined) {
  const d = parseUtc(s);
  return d ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}
