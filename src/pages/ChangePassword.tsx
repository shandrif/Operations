import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Logo, PageHead } from '../components/ui';

export default function ChangePassword({ forced = false }: { forced?: boolean }) {
  const { refresh, logout, user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next !== confirm) return setError('The new passwords do not match.');
    setBusy(true);
    try {
      await api('/auth/password', { body: { current, next } });
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const form = (
    <form className="card" onSubmit={submit} style={{ maxWidth: 440 }}>
      {forced && (
        <>
          <h2 style={{ marginBottom: 6 }}>Set your password</h2>
          <p className="muted small" style={{ marginBottom: 18 }}>
            Welcome, {user?.name}. Replace the temporary password before you continue.
          </p>
        </>
      )}
      <ErrorBox error={error} />
      {done && <div className="notice">Password changed.</div>}
      <div className="field">
        <label htmlFor="cur">{forced ? 'Temporary password' : 'Current password'}</label>
        <input id="cur" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="new">New password</label>
        <input id="new" type="password" autoComplete="new-password" minLength={10} required value={next} onChange={(e) => setNext(e.target.value)} />
        <span className="hint">At least 10 characters.</span>
      </div>
      <div className="field">
        <label htmlFor="conf">Confirm new password</label>
        <input id="conf" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      <div className="row">
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        {forced && <button type="button" className="btn secondary" onClick={logout}>Sign out</button>}
      </div>
    </form>
  );

  if (!forced)
    return (
      <>
        <PageHead title="Change password" sub="Changing your password signs you out on other devices." />
        {form}
      </>
    );

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <Logo />
          <div className="brand-name">Half Million Operations</div>
        </div>
        {form}
      </div>
    </div>
  );
}
