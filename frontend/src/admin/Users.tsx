import { useState, type FormEvent } from "react";
import type { Role, User } from "@tm/shared";
import { api } from "../api/client.ts";
import { useAuth } from "../api/auth.tsx";
import { useApi } from "./useApi.ts";
import { generatePassword } from "./password.ts";

type Row = User & { createdAt: string; attempts: number };
type Creds = { name: string; email: string; password: string; reset?: boolean };

export default function Users() {
  const { user: me } = useAuth();
  const { data, err, setErr, reload } = useApi<Row[]>("/admin/users");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [creds, setCreds] = useState<Creds | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const show = (c: Creds) => { setCreds(c); setCopied(false); };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const u = await api<User>("/admin/users", { body: form });
      show({ name: u.name, email: u.email, password: form.password });
      setForm({ name: "", email: "", password: "" });
      reload();
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  const reset = (u: Row) => {
    if (!confirm(`Set a new random password for ${u.name} (${u.email})? The old password stops working.`)) return;
    const password = generatePassword(u.role === "ADMIN" ? 16 : 14);
    api(`/admin/users/${u.id}/password`, { method: "PUT", body: { password } })
      .then(() => show({ name: u.name, email: u.email, password, reset: true }))
      .catch((e: Error) => setErr(e.message));
  };
  const toggle = (u: Row) => {
    const role: Role = u.role === "ADMIN" ? "STUDENT" : "ADMIN";
    if (confirm(`Change ${u.name} (${u.email}) to ${role}?`))
      api(`/admin/users/${u.id}`, { method: "PUT", body: { role } }).then(reload).catch((e: Error) => setErr(e.message));
  };
  const copy = () => {
    if (!creds) return;
    navigator.clipboard.writeText(`Email: ${creds.email}\nPassword: ${creds.password}\nSign in at ${location.origin}/login`)
      .then(() => setCopied(true), () => setErr("Could not copy; select the text instead"));
  };

  return (
    <>
      <h1>Users</h1>
      {err && <p className="adm-err" role="alert">{err}</p>}
      {creds && (
        <div className="adm-card" role="status">
          <p><b>{creds.reset ? "Password reset" : "Account created"} for {creds.name}.</b> Give these to them. The password is not shown again.</p>
          <pre className="adm-creds">Email: {creds.email}{"\n"}Password: {creds.password}</pre>
          <div className="adm-row">
            <button className="adm-btn" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            <button className="adm-btn" onClick={() => setCreds(null)}>Done</button>
          </div>
        </div>
      )}
      <form className="adm-card adm-form" onSubmit={create}>
        <p className="adm-hint">There is no public sign-up. Add each student here and give them their email and password.</p>
        <div className="adm-grid">
          <label className="adm-field"><span>Name</span><input required maxLength={100} value={form.name} onChange={(e) => set("name", e.target.value)} /></label>
          <label className="adm-field"><span>Email</span><input type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} /></label>
          <label className="adm-field"><span>Password <small>(min 8)</small></span>
            <span className="adm-row" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
              <input required minLength={8} autoComplete="off" spellCheck={false} value={form.password} onChange={(e) => set("password", e.target.value)} style={{ flex: 1, minWidth: 0 }} />
              <button type="button" className="adm-btn" onClick={() => set("password", generatePassword())}>Generate</button>
            </span>
          </label>
        </div>
        <div><button className="adm-btn adm-primary" disabled={busy}>{busy ? "Creating…" : "Create student"}</button></div>
      </form>
      <div className="adm-card adm-scroll">
        <table className="adm-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Attempts</th><th>Joined</th><th /></tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td><span className={"adm-badge " + (u.role === "ADMIN" ? "adm-ok" : "")}>{u.role}</span></td>
                <td>{u.attempts}</td><td>{new Date(u.createdAt).toLocaleDateString()}</td>
                <td className="adm-row" style={{ marginBottom: 0, flexWrap: "nowrap" }}>
                  <button className="adm-btn adm-sm" onClick={() => reset(u)}>Reset password</button>
                  <button className="adm-btn adm-sm" disabled={u.id === me?.id} title={u.id === me?.id ? "You cannot change your own role" : ""} onClick={() => toggle(u)}>
                    Make {u.role === "ADMIN" ? "student" : "admin"}</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
