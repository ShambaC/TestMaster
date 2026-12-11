import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../api/auth.tsx";
import "./admin.css";

const links: [string, string][] = [["/admin", "Tests"], ["/admin/ai", "AI Import"], ["/admin/attempts", "Attempts"], ["/admin/users", "Users"], ["/admin/settings", "Settings"]];

export default function AdminLayout() {
  const { logout } = useAuth();
  return (
    <div className="adm">
      <header className="adm-bar">
        <strong className="adm-brand">TestMaster Admin</strong>
        <nav aria-label="Admin">
          {links.map(([to, label]) => <NavLink key={to} to={to} end={to === "/admin"}>{label}</NavLink>)}
        </nav>
        <span className="adm-spacer" />
        <a href="/">Student view</a>
        <button className="adm-btn adm-sm" onClick={logout}>Logout</button>
      </header>
      <main className="adm-main"><Outlet /></main>
    </div>
  );
}
