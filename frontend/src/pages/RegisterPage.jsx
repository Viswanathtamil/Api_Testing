import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Hero, Network } from "./LoginPage.jsx";

const REGISTER_URL = (import.meta.env.VITE_LOGIN_API_URL || "").replace(/\/login\/?$/, "/register");

function EyeIcon({ open }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? (
        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a19.8 19.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 5c7 0 11 7 11 7a19.7 19.7 0 0 1-3.17 4.19M1 1l22 22" />
      ) : (
        <>
          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

export default function RegisterPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", confirm: "" });
  const [show, setShow] = useState({ password: false, confirm: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");

  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    const username = form.username.trim();
    const { password, confirm } = form;
    if (username.length < 3) return setError("Username needs at least 3 characters.");
    if (password.length < 3) return setError("Password needs at least 3 characters.");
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
      // login() panna udane page maaridum, so message ah mudhalla kaatti wait pannrom
      setSuccess("Registration successful! ");
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await login(username, password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setSuccess("");
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const field = (name, label, type, autoComplete) => {
    const isPw = type === "password";
    const visible = isPw && show[name];
    return (
      <div className="lp-field">
        <label htmlFor={`rp-${name}`}>{label}</label>
        <div className={isPw ? "lp-pw" : undefined}>
          <input
            id={`rp-${name}`}
            type={visible ? "text" : type}
            autoComplete={autoComplete}
            value={form[name]}
            onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          />
          {isPw && (
            <button
              type="button"
              className="lp-eye lp-eye-icon"
              onClick={() => setShow({ ...show, [name]: !show[name] })}
              aria-label={visible ? "Hide password" : "Show password"}
            >
              <EyeIcon open={visible} />
            </button>
          )}
        </div>
      </div>
    );
  };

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
          {success && (
            <div
              role="status"
              style={{ margin: "0 0 14px", padding: "10px 12px", borderRadius: 10, background: "#dcf5e4",
                       border: "1px solid #a7e0bd", color: "#0f7a35", fontSize: 13, fontWeight: 600 }}
            >
              ✓ {success}
            </div>
          )}
          <button type="submit" className="lp-submit" disabled={busy}>
            {success ? "Account created" : busy ? "Creating account…" : "Create account"}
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