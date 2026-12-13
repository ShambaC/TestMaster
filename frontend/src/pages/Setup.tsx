import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../api/auth.tsx";
import { AuthCard } from "./Login.tsx";

/** First run: create the admin account. Only reachable while no admin exists. */
export default function Setup() {
  const { needsSetup, user, setup } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  if (!needsSetup) return <Navigate to={user ? "/admin" : "/login"} replace />;
  const submit = async () => {
    if (password !== confirm) throw new Error("Passwords do not match");
    await setup(name, email, password);
  };
  return (
    <AuthCard label="Create admin account" to="/admin" submit={submit} footer="Welcome! No admin exists yet. This account will manage tests, students and AI settings.">
      <label>Name<input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password (min 12)<input type="password" required minLength={12} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label>Confirm password<input type="password" required minLength={12} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    </AuthCard>
  );
}
