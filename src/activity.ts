import { parseUtc, type AuditEntry } from './api';
import type { ExportSheet } from './excel';

const ACTIONS: Record<string, string> = {
  login: 'Signed in',
  change_password: 'Changed password',
  reset_password: 'Reset password',
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  remove: 'Removed',
  restore: 'Put back',
  email: 'Emailed',
  upload: 'Uploaded',
};

const details = (e: AuditEntry): Record<string, any> | null => {
  try {
    return e.details ? JSON.parse(e.details) : null;
  } catch {
    return null;
  }
};

export function describe(e: AuditEntry) {
  const a = ACTIONS[e.action] ?? e.action;
  const d = details(e);
  if (e.action === 'login' || e.action === 'change_password') return a;
  if (e.action === 'reset_password') return d?.name ? `Reset the password for ${d.name}` : 'Reset a password';
  if (e.action === 'email') return `Emailed "${d?.subject ?? 'an email'}" to ${(d?.to ?? []).join(', ') || 'nobody'}`;
  if (e.entity === 'email settings') return 'Changed email notifications';
  if (e.entity === 'production' && d?.date) return `${a} production for ${d.date}`;
  if (e.entity === 'stock' && d?.date) return `${a} stock on hand for ${d.date}`;
  if (e.entity === 'week' && d?.week_start) return `${a} the weekly report for the week of ${d.week_start}`;
  if (e.entity === 'supplier meetings question') return d?.had_meetings ? 'Reported supplier meetings' : 'Reported no supplier meetings';
  if (d?.name) return `${a} ${e.entity} "${d.name}"`;
  if (d?.email) return `${a} ${e.entity} ${d.email}`;
  return `${a} ${e.entity}`;
}

/** Same as describe(), lower-case first letter to follow a name: "Shan created …". */
export const describeAfterName = (e: AuditEntry) => {
  const s = describe(e);
  return s.charAt(0).toLowerCase() + s.slice(1);
};

export function activitySheet(entries: AuditEntry[]): ExportSheet<AuditEntry> {
  return {
    name: 'Activity log',
    rows: entries,
    columns: [
      { header: 'When', value: (e) => parseUtc(e.at), format: 'dd-mmm-yyyy hh:mm', width: 20 },
      { header: 'User', value: (e) => e.user_name ?? '', width: 22 },
      { header: 'Email', value: (e) => e.user_email ?? '', width: 28 },
      { header: 'Department', value: (e) => e.department_name ?? '', width: 18 },
      { header: 'Action', value: (e) => describe(e), width: 44 },
      { header: 'Details', value: (e) => e.details ?? '', width: 50 },
    ],
  };
}
