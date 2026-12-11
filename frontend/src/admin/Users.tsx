import type { Role, User } from "@tm/shared";
import { api } from "../api/client.ts";
import { useAuth } from "../api/auth.tsx";
import { useApi } from "./useApi.ts";

type Row = User & { createdAt: string; attempts: number };

export default function Users() {
  const { user: me } = useAuth();
  const { data, err, setErr, reload } = useApi<Row[]>("/admin/users");
  const toggle = (u: Row) => {
    const role: Role = u.role === "ADMIN" ? "STUDENT" : "ADMIN";
    if (confirm(`Change ${u.name} (${u.email}) to ${role}?`))
      api(`/admin/users/${u.id}`, { method: "PUT", body: { role } }).then(reload).catch((e: Error) => setErr(e.message));
  };
  return (
    <>
      <h1>Users</h1>
      {err && <p className="adm-err" role="alert">{err}</p>}
      <div className="adm-card adm-scroll">
        <table className="adm-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Attempts</th><th>Joined</th><th /></tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td><span className={"adm-badge " + (u.role === "ADMIN" ? "adm-ok" : "")}>{u.role}</span></td>
                <td>{u.attempts}</td><td>{new Date(u.createdAt).toLocaleDateString()}</td>
                <td><button className="adm-btn adm-sm" disabled={u.id === me?.id} title={u.id === me?.id ? "You cannot change your own role" : ""} onClick={() => toggle(u)}>
                  Make {u.role === "ADMIN" ? "student" : "admin"}</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
