import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../api/auth.tsx";
import "./pages.css";

/** Shared card for Login, Register and Setup. `submit` throws on failure; success redirects (to `to`, else back where the user came from). */
export function AuthCard({ submit, children, footer, label = "Sign In", to }: { submit: () => Promise<void>; children: ReactNode; footer: ReactNode; label?: string; to?: string }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try { await submit(); nav(to ?? from, { replace: true }); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <div className="pg-auth">
      <div className="pg-auth-card">
        <div className="pg-auth-head">TestMaster — Practice CBT</div>
        <form onSubmit={onSubmit}>
          {err && <div className="pg-err" role="alert">{err}</div>}
          {children}
          <button className="pg-btn" disabled={busy}>{busy ? "Please wait…" : label}</button>
        </form>
        <div className="pg-auth-foot">{footer}</div>
      </div>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <AuthCard submit={() => login(email, password)} footer={<>New here? <Link to="/register">Create an account</Link></>}>
      <label>Email<input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    </AuthCard>
  );
}
