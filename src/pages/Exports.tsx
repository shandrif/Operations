import { useState } from 'react';
import { api, parseUtc, type AuditEntry, type Department, type User } from '../api';
import { ErrorBox, PageHead, useLoad } from '../components/ui';
import { modules } from '../departments';
import { exportWorkbook, type ExportSheet } from '../excel';
import { activitySheet } from './Activity';

export default function Exports() {
  const { data, error } = useLoad(() => api<{ departments: Department[] }>('/departments'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fullExport = () =>
    run('all', async () => {
      const depts = data!.departments;
      const [{ users }, { entries }] = await Promise.all([
        api<{ users: User[] }>('/users'),
        api<{ entries: AuditEntry[] }>('/audit?limit=5000'),
      ]);
      const sheets: ExportSheet[] = [departmentsSheet(depts), usersSheet(users)];
      for (const d of depts) if (modules[d.slug]) sheets.push(...(await modules[d.slug].exportSheets(d)));
      sheets.push(activitySheet(entries));
      await exportWorkbook('Operations', 'Full export, all departments', sheets);
    });

  const deptExport = (d: Department) =>
    run(`d${d.id}`, async () => {
      const sheets = modules[d.slug] ? await modules[d.slug].exportSheets(d) : [];
      const { entries } = await api<{ entries: AuditEntry[] }>(`/audit?department_id=${d.id}&limit=5000`);
      sheets.push(activitySheet(entries));
      await exportWorkbook(d.name, 'Admin export', sheets);
    });

  return (
    <>
      <PageHead title="Exports" sub="HM-branded Excel workbooks with every department's data." />
      <ErrorBox error={error ?? err} />

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>Full export</h2>
            <p className="muted small">One workbook: departments, users, every department's data and the activity log.</p>
          </div>
          <button className="btn tan" disabled={!data || !!busy} onClick={fullExport}>
            {busy === 'all' ? 'Preparing…' : 'Export everything'}
          </button>
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 12 }}>By department</h2>
        <table className="data">
          <tbody>
            {data?.departments.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.name}</strong>
                  <div className="muted small">{modules[d.slug] ? 'All department data and activity' : 'Activity only. Data appears once the workflow is live.'}</div>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn secondary small" disabled={!!busy} onClick={() => deptExport(d)}>
                    {busy === `d${d.id}` ? 'Preparing…' : 'Export'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function departmentsSheet(depts: Department[]): ExportSheet<Department> {
  return {
    name: 'Departments',
    rows: depts,
    columns: [
      { header: 'Department', value: (d) => d.name, width: 24 },
      { header: 'Description', value: (d) => d.description, width: 44 },
      { header: 'Manager', value: (d) => d.manager_name ?? '', width: 24 },
      { header: 'Manager email', value: (d) => d.manager_email ?? '', width: 30 },
      { header: 'Status', value: (d) => (d.active ? 'Active' : 'Inactive'), width: 12 },
      { header: 'Workflow', value: (d) => (modules[d.slug] ? 'Live' : 'Setting up'), width: 14 },
      { header: 'Created', value: (d) => parseUtc(d.created_at), format: 'dd-mmm-yyyy', width: 14 },
    ],
  };
}

function usersSheet(users: User[]): ExportSheet<User> {
  return {
    name: 'Users',
    rows: users,
    columns: [
      { header: 'Name', value: (u) => u.name, width: 24 },
      { header: 'Email', value: (u) => u.email, width: 30 },
      { header: 'Role', value: (u) => (u.role === 'admin' ? 'Admin' : 'Manager'), width: 12 },
      { header: 'Department', value: (u) => u.department_name ?? 'All', width: 20 },
      { header: 'Status', value: (u) => (u.active ? 'Active' : 'Inactive'), width: 12 },
      { header: 'Last sign-in', value: (u) => parseUtc(u.last_login_at), format: 'dd-mmm-yyyy hh:mm', width: 20 },
    ],
  };
}
