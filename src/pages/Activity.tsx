import { useState } from 'react';
import { api, fmtDateTime, parseUtc, type AuditEntry, type Department } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, PageHead, useLoad } from '../components/ui';
import type { ExportSheet } from '../excel';

const ACTIONS: Record<string, string> = {
  login: 'Signed in',
  change_password: 'Changed password',
  reset_password: 'Reset password',
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
};

export function describe(e: AuditEntry) {
  const a = ACTIONS[e.action] ?? e.action;
  if (e.action === 'login' || e.action === 'change_password') return a;
  if (e.action === 'reset_password') {
    try {
      const d = e.details ? JSON.parse(e.details) : null;
      if (d?.name) return `Reset the password for ${d.name}`;
    } catch {
      /* ignore */
    }
    return 'Reset a password';
  }
  let what = e.entity;
  try {
    const d = e.details ? JSON.parse(e.details) : null;
    if (d?.name) what += ` "${d.name}"`;
    else if (d?.email) what += ` ${d.email}`;
  } catch {
    /* ignore */
  }
  return `${a} ${what}`;
}

/** Same as describe(), starting lower-case to follow a name: "Shan created user …". */
export function describeAfterName(e: AuditEntry) {
  const s = describe(e);
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function activitySheet(entries: AuditEntry[]): ExportSheet<AuditEntry> {
  return {
    name: 'Activity log',
    rows: entries,
    columns: [
      { header: 'When', value: (e) => parseUtc(e.at), format: 'dd-mmm-yyyy hh:mm', width: 20 },
      { header: 'User', value: (e) => e.user_name ?? '', width: 22 },
      { header: 'Email', value: (e) => e.user_email ?? '', width: 28 },
      { header: 'Department', value: (e) => e.department_name ?? '', width: 18 },
      { header: 'Action', value: (e) => describe(e), width: 40 },
      { header: 'Details', value: (e) => e.details ?? '', width: 50 },
    ],
  };
}

export default function Activity() {
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';
  const [dept, setDept] = useState('');
  const depts = useLoad(() => (isAdmin ? api<{ departments: Department[] }>('/departments') : Promise.resolve(null)), []);
  const { data, error } = useLoad(
    () => api<{ entries: AuditEntry[] }>(`/audit?limit=300${dept ? `&department_id=${dept}` : ''}`),
    [dept],
  );

  return (
    <>
      <PageHead title="Activity log" sub="Every sign-in and change, newest first.">
        {isAdmin && (
          <select value={dept} onChange={(e) => setDept(e.target.value)} style={{ width: 220 }} aria-label="Filter by department">
            <option value="">All departments</option>
            {depts.data?.departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        )}
      </PageHead>
      <ErrorBox error={error} />
      <div className="card">
        {!data ? (
          <p className="muted">Loading…</p>
        ) : data.entries.length === 0 ? (
          <div className="empty">No activity yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  {isAdmin && <th>Department</th>}
                  <th>What</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(e.at)}</td>
                    <td>{e.user_name ?? '—'}</td>
                    {isAdmin && <td>{e.department_name ?? <span className="muted">—</span>}</td>}
                    <td>{describe(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
