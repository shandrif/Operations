import { useState, type FormEvent } from 'react';
import { api, type Department } from '../api';
import { ErrorBox, Modal, PageHead, useLoad } from '../components/ui';

export default function Departments() {
  const { data, error, reload } = useLoad(() => api<{ departments: Department[] }>('/departments'), []);
  const [editing, setEditing] = useState<Department | 'new' | null>(null);

  return (
    <>
      <PageHead title="Departments" sub="Add a department, then give it a manager on the Users page.">
        <button className="btn" onClick={() => setEditing('new')}>Add department</button>
      </PageHead>
      <ErrorBox error={error} />
      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Department</th>
                <th>Description</th>
                <th>Manager</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.departments.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong></td>
                  <td className="muted">{d.description || '—'}</td>
                  <td>{d.manager_name ? <>{d.manager_name}<div className="muted small">{d.manager_email}</div></> : <span className="muted">Not assigned</span>}</td>
                  <td>{d.active ? <span className="badge good">Active</span> : <span className="badge">Inactive</span>}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn secondary small" onClick={() => setEditing(d)}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {editing && (
        <DepartmentForm
          department={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function DepartmentForm({ department, onClose, onSaved }: { department: Department | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(department?.name ?? '');
  const [description, setDescription] = useState(department?.description ?? '');
  const [active, setActive] = useState(department ? !!department.active : true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (department) await api(`/departments/${department.id}`, { method: 'PATCH', body: { name, description, active } });
      else await api('/departments', { body: { name, description } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={department ? `Edit ${department.name}` : 'Add department'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="field">
          <label htmlFor="dn">Name</label>
          <input id="dn" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label htmlFor="dd">Description</label>
          <textarea id="dd" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        {department && (
          <label className="row" style={{ marginBottom: 14 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active
          </label>
        )}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
