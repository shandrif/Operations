import { useState, type FormEvent } from 'react';
import { api, fmtDateTime, type Department, type User } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Modal, PageHead, useLoad } from '../components/ui';

export default function Users() {
  const { user: me } = useAuth();
  const users = useLoad(() => api<{ users: User[] }>('/users'), []);
  const depts = useLoad(() => api<{ departments: Department[] }>('/departments'), []);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [secret, setSecret] = useState<{ name: string; email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = async (u: User) => {
    if (!confirm(`Reset the password for ${u.name}? Their current password stops working.`)) return;
    setError(null);
    try {
      const r = await api<{ temporary_password: string }>(`/users/${u.id}/reset-password`, { method: 'POST' });
      setSecret({ name: u.name, email: u.email, password: r.temporary_password });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggle = async (u: User) => {
    setError(null);
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } });
      users.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <PageHead title="Users" sub="The admin, plus one manager account per department.">
        <button className="btn" onClick={() => setEditing('new')}>Add user</button>
      </PageHead>
      <ErrorBox error={users.error ?? error} />

      {secret && (
        <div className="notice">
          Temporary password for <strong>{secret.name}</strong> ({secret.email}): <span className="secret">{secret.password}</span>
          <br />
          Share it with them privately. They will be asked to set their own password when they sign in. It is not shown again.{' '}
          <button className="btn secondary small" onClick={() => setSecret(null)}>Done</button>
        </div>
      )}

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Department</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.data?.users.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong><div className="muted small">{u.email}</div></td>
                  <td>{u.role === 'admin' ? 'Admin' : 'Manager'}</td>
                  <td>{u.department_name ?? <span className="muted">All</span>}</td>
                  <td className="small">{fmtDateTime(u.last_login_at)}</td>
                  <td>
                    {!u.active ? <span className="badge">Inactive</span> : u.must_change_password ? <span className="badge tan">Invited</span> : <span className="badge good">Active</span>}
                  </td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn secondary small" onClick={() => setEditing(u)}>Edit</button>
                      <button className="btn secondary small" onClick={() => reset(u)}>Reset password</button>
                      {u.id !== me!.id && (
                        <button className={`btn small ${u.active ? 'danger' : 'secondary'}`} onClick={() => toggle(u)}>
                          {u.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <UserForm
          user={editing === 'new' ? null : editing}
          departments={depts.data?.departments ?? []}
          onClose={() => setEditing(null)}
          onSaved={(pw, u) => {
            setEditing(null);
            if (pw) setSecret({ name: u.name, email: u.email, password: pw });
            users.reload();
          }}
        />
      )}
    </>
  );
}

function UserForm({
  user,
  departments,
  onClose,
  onSaved,
}: {
  user: User | null;
  departments: Department[];
  onClose: () => void;
  onSaved: (tempPassword: string | null, u: User) => void;
}) {
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [role, setRole] = useState<'admin' | 'manager'>(user?.role ?? 'manager');
  const [departmentId, setDepartmentId] = useState(String(user?.department_id ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const free = departments.filter((d) => d.active && (!d.manager_id || d.manager_id === user?.id));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (user) {
        const r = await api<{ user: User }>(`/users/${user.id}`, {
          method: 'PATCH',
          body: { name, email, ...(user.role === 'manager' ? { department_id: Number(departmentId) } : {}) },
        });
        onSaved(null, r.user);
      } else {
        const r = await api<{ user: User; temporary_password: string }>('/users', {
          body: { name, email, role, department_id: role === 'manager' ? Number(departmentId) : null },
        });
        onSaved(r.temporary_password, r.user);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={user ? `Edit ${user.name}` : 'Add user'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="field">
          <label htmlFor="un">Full name</label>
          <input id="un" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label htmlFor="ue">Email</label>
          <input id="ue" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {!user && (
          <div className="field">
            <label htmlFor="ur">Role</label>
            <select id="ur" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'manager')}>
              <option value="manager">Department manager</option>
              <option value="admin">Admin (sees everything)</option>
            </select>
          </div>
        )}
        {role === 'manager' && (
          <div className="field">
            <label htmlFor="ud">Department</label>
            <select id="ud" required value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Choose…</option>
              {free.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <span className="hint">Only departments without a manager are listed.</span>
          </div>
        )}
        {!user && <p className="muted small" style={{ marginBottom: 12 }}>A temporary password is created for you to share with them.</p>}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : user ? 'Save' : 'Create user'}</button>
        </div>
      </form>
    </Modal>
  );
}
