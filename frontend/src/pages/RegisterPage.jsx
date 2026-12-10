import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Hero, Network } from "./LoginPage.jsx";

const REGISTER_URL = (import.meta.env.VITE_LOGIN_API_URL || "").replace(/\/login\/?$/, "/register");

export default function RegisterPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    const username = form.username.trim();
    const { password, confirm } = form;
    if (username.length < 3) return setError("Username needs at least 3 characters.");
    if (password.length < 8) return setError("Password needs at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch(REGISTER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      }).catch(() => {
        throw new Error("Could not reach the server. Check that it is running.");
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not create the account.");
      await login(username, password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const field = (name, label, type, autoComplete) => (
    <div className="lp-field">
      <label htmlFor={`rp-${name}`}>{label}</label>
      <input
        id={`rp-${name}`}
        type={type}
        autoComplete={autoComplete}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="lp-page">
      <Network />
      <div className="lp-vignette" aria-hidden="true" />
      <div className="lp-shell">
        <Hero />
        <form className="lp-card" onSubmit={submit} noValidate>
          <h2>Create account</h2>
          <p className="lp-sub">Choose a username and password.</p>
          {field("username", "Username", "text", "username")}
          {field("password", "Password", "password", "new-password")}
          {field("confirm", "Confirm password", "password", "new-password")}
          {error && <div className="lp-error" role="alert">{error}</div>}
          <button type="submit" className="lp-submit" disabled={busy}>
            {busy ? "Creating account…" : "Create account"}
          </button>
          <p className="lp-sub" style={{ textAlign: "center", margin: "24px 0 0" }}>
            Already have an account?{" "}
            <Link to="/login" style={{ color: "#1560ec", fontWeight: 600, textDecoration: "none" }}>Sign in</Link>
          </p>
        </form>
      </div>
    </div>
  );
}