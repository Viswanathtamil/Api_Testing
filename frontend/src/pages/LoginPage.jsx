import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

/* ---------- Network background (generated once, same every render) ---------- */
function seeded(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildNetwork() {
  const rnd = seeded(7);
  const W = 1200;
  const H = 800;
  const nodes = [];
  // jittered grid keeps nodes spread out instead of clumping
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) {
      nodes.push({
        x: 60 + c * 160 + rnd() * 90,
        y: 60 + r * 170 + rnd() * 90,
        r: 2.5 + rnd() * 3.5,
        hub: rnd() > 0.82,
      });
    }
  }
  const edges = [];
  const seen = new Set();
  nodes.forEach((n, i) => {
    const near = nodes
      .map((m, j) => ({ j, d: Math.hypot(n.x - m.x, n.y - m.y) }))
      .filter((o) => o.j !== i)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    near.forEach(({ j }) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push([i, j]);
      }
    });
  });
  return { nodes, edges, W, H };
}

export function Network() {
  const { nodes, edges, W, H } = useMemo(buildNetwork, []);
  // a handful of edges carry a travelling "request" dot
  const packets = edges.filter((_, i) => i % 6 === 0);

  return (
    <svg
      className="lp-net"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <filter id="lp-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g stroke="#2f7bff" strokeOpacity="0.38" strokeWidth="1.2">
        {edges.map(([a, b]) => (
          <line key={`${a}-${b}`} x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y} />
        ))}
      </g>

      <g filter="url(#lp-glow)">
        {nodes.map((n, i) => (
          <circle
            key={i}
            cx={n.x}
            cy={n.y}
            r={n.hub ? n.r + 3 : n.r}
            fill={n.hub ? "#7fd0ff" : "#3d8bff"}
            fillOpacity={n.hub ? 1 : 0.85}
          />
        ))}
      </g>

      <g className="lp-packets" filter="url(#lp-glow)">
        {packets.map(([a, b], i) => (
          <circle key={`p-${a}-${b}`} r="3.2" fill="#c6ecff">
            <animateMotion
              dur={`${3.2 + (i % 4) * 0.7}s`}
              begin={`${(i % 5) * 0.6}s`}
              repeatCount="indefinite"
              path={`M${nodes[a].x},${nodes[a].y} L${nodes[b].x},${nodes[b].y}`}
            />
          </circle>
        ))}
      </g>
    </svg>
  );
}

/* ---------- Left side text ---------- */
export function Hero() {
  return (
    <section className="lp-hero">
      <div className="lp-mark" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="5" cy="12" r="2.2" />
          <circle cx="19" cy="5" r="2.2" />
          <circle cx="19" cy="19" r="2.2" />
          <path d="M7 11l10-5M7 13l10 5" />
        </svg>
      </div>
      <h1>API Testing</h1>
      <p className="lp-lead">
        Load your OpenAPI file, add your credentials, and check every endpoint in one place.
      </p>
      <ul className="lp-points">
        <li>8 authentication types, set separately for each domain</li>
        <li>Run a single request or check a whole module at once</li>
        <li>Download a report of every result</li>
      </ul>
    </section>
  );
}

/* ---------- Page ---------- */
export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await login(username.trim(), password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err?.message || "Login failed. Check your username and password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lp-page">
      <Network />
      <div className="lp-vignette" aria-hidden="true" />

      <div className="lp-shell">
        <Hero />

        <form className="lp-card" onSubmit={submit} noValidate>
          <h2>Sign in</h2>
          <p className="lp-sub">Use your account to open the API tester.</p>

          <div className="lp-field">
            <label htmlFor="lp-user">Username</label>
            <input
              id="lp-user"
              type="text"
              autoComplete="username"
              autoFocus
              placeholder="Enter your username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="lp-field">
            <label htmlFor="lp-pass">Password</label>
            <div className="lp-pw">
              <input
                id="lp-pass"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="lp-eye"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          {error && (
            <div className="lp-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="lp-submit" disabled={busy}>
            {busy ? "Signing in…" : "Login"}
          </button>
          <p className="lp-sub" style={{ textAlign: "center", margin: "24px 0 0" }}>
            New here?{" "}
            <Link to="/register" style={{ color: "#1560ec", fontWeight: 600, textDecoration: "none" }}>Create account</Link>
          </p>
        </form>
      </div>
    </div>
  );
}