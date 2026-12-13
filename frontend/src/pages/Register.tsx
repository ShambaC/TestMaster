import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../api/auth.tsx";
import { AuthCard } from "./Login.tsx";

export default function Register() {
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const submit = async () => {
    if (password !== confirm) throw new Error("Passwords do not match");
    await register(name, email, password);
  };
  return (
    <AuthCard label="Create account" submit={submit} footer={<>Already registered? <Link to="/login">Sign in</Link></>}>
      <label>Name<input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password (min 8)<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label>Confirm password<input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    </AuthCard>
  );
}
