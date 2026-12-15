import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Department, type User } from './api';

interface AuthState {
  user: User | null;
  department: Department | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [department, setDepartment] = useState<Department | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User; department: Department | null }>('/auth/me');
      setUser(r.user);
      setDepartment(r.department);
    } catch {
      setUser(null);
      setDepartment(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    await api('/auth/login', { body: { email, password } });
    await refresh();
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setDepartment(null);
  };

  return <Ctx.Provider value={{ user, department, loading, refresh, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
