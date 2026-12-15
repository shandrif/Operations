import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import ChangePassword from './pages/ChangePassword';
import Overview from './pages/Overview';
import Departments from './pages/Departments';
import Users from './pages/Users';
import Activity from './pages/Activity';
import Exports from './pages/Exports';
import DepartmentHome from './pages/DepartmentHome';

export default function App() {
  const { user, department, loading } = useAuth();

  if (loading) return <div className="auth muted">Loading…</div>;
  if (!user) return <Login />;
  if (user.must_change_password) return <ChangePassword forced />;

  const isAdmin = user.role === 'admin';
  const home = isAdmin ? '/' : `/d/${department?.slug ?? ''}`;

  return (
    <Routes>
      <Route element={<Layout />}>
        {isAdmin ? (
          <>
            <Route path="/" element={<Overview />} />
            <Route path="/departments" element={<Departments />} />
            <Route path="/users" element={<Users />} />
            <Route path="/exports" element={<Exports />} />
          </>
        ) : (
          <Route path="/" element={<Navigate to={home} replace />} />
        )}
        <Route path="/d/:slug" element={<DepartmentHome />} />
        <Route path="/activity" element={<Activity />} />
        <Route path="/account" element={<ChangePassword />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}
