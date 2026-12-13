import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { AuthResult, User } from "@tm/shared";
import { api, getToken, setToken } from "./client.ts";

interface AuthCtx {
  user: User | null;
  loading: boolean;
  /** No admin exists yet: the site must be set up first. */
  needsSetup: boolean;
  setup: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}
const Ctx = createContext<AuthCtx>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => {
    // a failed status check leaves needsSetup false, so the setup form never shows by mistake
    const setup = api<{ needsSetup: boolean }>("/auth/setup").then((r) => setNeedsSetup(r.needsSetup), () => {});
    const me = getToken() ? api<User>("/auth/me").then(setUser).catch(() => setToken(null)) : null;
    Promise.all([setup, me]).finally(() => setLoading(false));
  }, []);
  const done = (r: AuthResult) => { setToken(r.token); setUser(r.user); };
  return (
    <Ctx.Provider value={{
      user, loading, needsSetup,
      setup: async (name, email, password) => { done(await api<AuthResult>("/auth/setup", { body: { name, email, password } })); setNeedsSetup(false); },
      login: async (email, password) => done(await api<AuthResult>("/auth/login", { body: { email, password } })),
      register: async (name, email, password) => done(await api<AuthResult>("/auth/register", { body: { name, email, password } })),
      logout: () => { setToken(null); setUser(null); },
    }}>{children}</Ctx.Provider>
  );
}

/** Route guard. */
export function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && user.role !== "ADMIN") return <Navigate to="/" replace />;
  return <>{children}</>;
}
