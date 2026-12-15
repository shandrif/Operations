import { Link } from 'react-router-dom';
import { api, fmtDateTime, type AuditEntry, type Department } from '../api';
import { ErrorBox, PageHead, Stat, useLoad } from '../components/ui';
import { modules } from '../departments';
import { describeAfterName } from './Activity';

interface OverviewData {
  departments: { n: number; active: number };
  users: { n: number; active: number; managers: number };
  activity: { id: number; name: string; slug: string; actions_7d: number; last_activity: string | null }[];
}

export default function Overview() {
  const o = useLoad(() => api<OverviewData>('/overview'), []);
  const d = useLoad(() => api<{ departments: Department[] }>('/departments'), []);
  const a = useLoad(() => api<{ entries: AuditEntry[] }>('/audit?limit=8'), []);
  const activity = new Map(o.data?.activity.map((x) => [x.id, x]));

  return (
    <>
      <PageHead title="Overview" sub="All departments at a glance." />
      <ErrorBox error={o.error ?? d.error ?? a.error} />

      <div className="grid grid-4" style={{ marginBottom: 24 }}>
        <Stat label="Departments" value={o.data?.departments.active ?? '–'} detail="Active" tone="tan" />
        <Stat label="Managers" value={o.data?.users.managers ?? '–'} detail="One per department" tone="teal" />
        <Stat label="Live workflows" value={d.data ? d.data.departments.filter((x) => modules[x.slug]).length : '–'} detail="Departments working in the app" />
        <Stat
          label="Actions this week"
          value={o.data ? o.data.activity.reduce((s, x) => s + x.actions_7d, 0) : '–'}
          detail="Across all departments"
        />
      </div>

      <div className="grid grid-2">
        <div>
          <div className="card-head">
            <h2>Departments</h2>
            <Link to="/departments" className="btn secondary small">Manage</Link>
          </div>
          <div className="grid">
            {d.data?.departments.map((dep) => {
              const act = activity.get(dep.id);
              return (
                <Link key={dep.id} to={`/d/${dep.slug}`} className="card dept-card">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2>{dep.name}</h2>
                    {!dep.active ? (
                      <span className="badge">Inactive</span>
                    ) : modules[dep.slug] ? (
                      <span className="badge good">Live</span>
                    ) : (
                      <span className="badge tan">Setting up</span>
                    )}
                  </div>
                  <p className="muted small">
                    Manager: {dep.manager_name ?? <em>not assigned</em>}
                    {' · '}
                    {act?.actions_7d ?? 0} {act?.actions_7d === 1 ? 'action' : 'actions'} this week
                    {act?.last_activity ? ` · last ${fmtDateTime(act.last_activity)}` : ''}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>

        <div>
          <div className="card-head">
            <h2>Recent activity</h2>
            <Link to="/activity" className="btn secondary small">View all</Link>
          </div>
          <div className="card">
            {a.data?.entries.length === 0 && <p className="muted">No activity yet.</p>}
            <table className="data">
              <tbody>
                {a.data?.entries.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <strong>{e.user_name ?? '—'}</strong> {describeAfterName(e)}
                      {e.department_name && <span className="muted"> · {e.department_name}</span>}
                      <div className="muted small">{fmtDateTime(e.at)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
