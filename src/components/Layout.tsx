import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { api, type Department } from '../api';
import { Logo, useLoad } from './ui';

export default function Layout() {
  const { user, department, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const isAdmin = user!.role === 'admin';
  const { data } = useLoad(() => api<{ departments: Department[] }>('/departments'), []);
  const departments = (data?.departments ?? []).filter((d) => d.active);

  // Close the phone menu after navigating.
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setOpen(false);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <span>
          <Logo /> <span className="brand-name">&nbsp;Operations</span>
        </span>
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </header>

      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <Logo />
          <div className="brand-name">
            Half Million
            <br />
            Operations
          </div>
        </div>

        <nav className="nav">
          {isAdmin && (
            <>
              <NavLink to="/" end>Overview</NavLink>
              <NavLink to="/exports">Exports</NavLink>
            </>
          )}
          <div className="nav-label">{isAdmin ? 'Departments' : 'My department'}</div>
          {(isAdmin ? departments : department ? [department] : []).map((d) => (
            <NavLink key={d.id} to={`/d/${d.slug}`}>
              {d.name}
            </NavLink>
          ))}
          <div className="nav-label">{isAdmin ? 'Administration' : 'More'}</div>
          {isAdmin && <NavLink to="/departments">Manage departments</NavLink>}
          {isAdmin && <NavLink to="/users">Users</NavLink>}
          <NavLink to="/activity">Activity log</NavLink>
        </nav>

        <div className="sidebar-foot">
          <div className="who">{user!.name}</div>
          <div className="role">{isAdmin ? 'Admin' : `${department?.name ?? ''} manager`}</div>
          <div className="links">
            <NavLink to="/account">Password</NavLink>
            <button onClick={logout}>Sign out</button>
          </div>
        </div>
      </aside>

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
