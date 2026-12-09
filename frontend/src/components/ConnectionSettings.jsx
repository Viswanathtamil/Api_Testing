import { useMemo, useState } from "react";
import BaseUrlSelect from "./BaseUrlSelect.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useSpec } from "../context/SpecContext.jsx";
import { getServers, originOf } from "../utils/parseSpec.js";
import { AUTH_TYPES, csrfCookieName, emptyAuth, fetchOAuthToken } from "../utils/token.js";
import AuthGuideModal from "./AuthGuideModal.jsx";

// CHANGED: auth types that send credentials in a header, where CSRF is normally NOT needed.
// Add other keys from AUTH_TYPES here if they also use header credentials.
const HEADER_AUTH_TYPES = ["bearer", "token"];

/**
 * Turn whatever is stored for a domain into an auth object.
 * Old values (a plain string token) still work:
 *   "Bearer abc"  -> type "bearer"
 *   "abc"         -> type "token"   (Authorization: Token abc)
 */
function toAuth(value) {
  if (value && typeof value === "object") return value;
  if (typeof value === "string" && value.trim()) {
    const isBearer = /^bearer\s/i.test(value.trim());
    return { ...emptyAuth(isBearer ? "bearer" : "token"), token: value };
  }
  return emptyAuth("token");
}

/**
 * Base URL = dropdown of every domain found in the file.
 * Authentication + CSRF = kept separately for each domain.
 */
export default function ConnectionSettings() {
  const { spec, baseUrl, setBaseUrl } = useSpec();
  const { tokens, setDomainToken } = useAuth();
  const [show, setShow] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [oauthMsg, setOauthMsg] = useState(null); // { ok, text }

  const servers = useMemo(() => (spec ? getServers(spec) : []), [spec]);
  const origin = originOf(baseUrl);

  const auth = toAuth(origin ? tokens[origin] : "");
  const typeInfo = AUTH_TYPES.find((t) => t.key === auth.type) || AUTH_TYPES[0];

  // CSRF settings live inside the same per-domain auth object
  const csrf = {
    enabled: auth.csrfEnabled ?? false,
    token: auth.csrfToken ?? "",
    cookieName: csrfCookieName(auth), // "csrftoken" unless the user typed another name
    cookieValue: auth.csrfCookieValue ?? "",
    headerName: auth.csrfHeaderName ?? "X-CSRFToken",
    headerMode: auth.csrfHeaderMode ?? false,
  };

  // Save changes for THIS domain only.
  const update = (patch) => origin && setDomainToken(origin, { ...auth, ...patch });

  // OAuth 2.0: fetch an access token with client credentials
  const getOAuthToken = async () => {
    if (!auth.tokenUrl || !auth.clientId || !auth.clientSecret) {
      setOauthMsg({ ok: false, text: "Enter Token URL, Client ID and Client Secret first." });
      return;
    }
    setOauthMsg({ ok: true, text: "Requesting token…" });
    try {
      const token = await fetchOAuthToken(auth);
      update({ token });
      setOauthMsg({ ok: true, text: "Token received." });
    } catch (err) {
      setOauthMsg({ ok: false, text: `Could not get token: ${err.message}` });
    }
  };

  // Password-style input with an eye toggle inside the box.
  const secretField = (id, placeholder, value, onChange) => (
    <div className="pw-wrap">
      <input
        id={id}
        type={show ? "text" : "password"}
        placeholder={placeholder}
        value={value}
        disabled={!origin}
        autoComplete="off"
        onChange={onChange}
      />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide secret" : "Show secret"}
        title={show ? "Hide" : "Show"}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {show ? (
            <>
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </>
          ) : (
            <>
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </>
          )}
        </svg>
      </button>
    </div>
  );

  return (
    <div className="conn-settings">
      <label htmlFor="base-url">
        Base URL <span style={{ color: "crimson" }}>*</span>
      </label>
      <BaseUrlSelect servers={servers} value={baseUrl} onChange={setBaseUrl} />
      <p className="muted small">
        {servers.length > 1
          ? `${servers.length} base URLs detected from your file. Pick one, or choose an API below and it changes by itself.`
          : "Detected from your file."}
      </p>

      <div className="auth-card">
        <h3>
          Authorization
          {origin && <span className="muted small"> for {new URL(origin).host}</span>}
        </h3>

        <div className="auth-field">
          <div className="ag-label-row">
            <label htmlFor="auth-type">Authentication Type</label>
            <button type="button" className="ag-link" onClick={() => setGuideOpen(true)}>
              ⓘ Auth guide
            </button>
          </div>
          <select
            id="auth-type"
            value={auth.type}
            disabled={!origin}
            onChange={(e) => {
              setOauthMsg(null);
              update({ type: e.target.value });
            }}
          >
            {AUTH_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {/* Fields come from AUTH_TYPES[type].fields, so every type is rendered the same way */}
        {typeInfo.fields.length > 0 && (
          <div className={typeInfo.fields.length > 1 ? "auth-grid" : ""}>
            {typeInfo.fields.map((f) => {
              const id = `auth-${f.id}`;
              const value = auth[f.id] ?? "";
              const onChange = (e) => update({ [f.id]: e.target.value });
              return (
                <div className="auth-field" key={f.id}>
                  <label htmlFor={id}>{f.label}</label>
                  {f.type === "password" ? (
                    secretField(id, f.ph || `Enter ${f.label.toLowerCase()}`, value, onChange)
                  ) : (
                    <input
                      id={id}
                      type="text"
                      placeholder={f.ph || `Enter ${f.label.toLowerCase()}`}
                      value={value}
                      disabled={!origin}
                      autoComplete="off"
                      onChange={onChange}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {typeInfo.action && (
          <button type="button" className="btn" disabled={!origin} onClick={getOAuthToken}>
            {typeInfo.action.label}
          </button>
        )}
        {oauthMsg && (
          <p className="small" style={{ color: oauthMsg.ok ? "green" : "crimson" }}>
            {oauthMsg.text}
          </p>
        )}

        {auth.type === "none" && (
          <p className="muted small">No authentication will be sent to this domain.</p>
        )}

        <span className={`auth-badge ${auth.type === "none" ? "none" : ""}`}>
          {typeInfo.label} selected
        </span>

        {/* ---------------- CSRF Configuration (per domain) ---------------- */}
        <div className="csrf-block">
          <div className="csrf-head">
            <h4>CSRF Configuration</h4>
            <label className="csrf-switch" htmlFor="csrf-on">
              <input
                id="csrf-on"
                type="checkbox"
                checked={csrf.enabled}
                disabled={!origin}
                onChange={(e) => update({ csrfEnabled: e.target.checked })}
              />
              Enable CSRF
            </label>
            <span className={`auth-badge ${csrf.enabled ? "" : "none"}`}>
              {csrf.enabled ? "Enabled" : "Disabled"}
            </span>
          </div>

          {/* CHANGED: hint for the "Bearer/token auth may not require CSRF" rule */}
          {csrf.enabled && !csrf.headerMode && HEADER_AUTH_TYPES.includes(auth.type) && (
            <p className="small" style={{ color: "#b45309" }}>
              CSRF is normally needed only for cookie/session authentication. Bearer and token
              requests usually don't need it. Turn it off unless your server requires it.
            </p>
          )}

          {csrf.enabled && (
            <>
              <div className="auth-grid">
                <div className="auth-field">
                  <label htmlFor="csrf-token">CSRF Token</label>
                  {secretField("csrf-token", "Enter CSRF Token", csrf.token, (e) =>
                    update({ csrfToken: e.target.value })
                  )}
                </div>
                <div className="auth-field">
                  <label htmlFor="csrf-header-name">CSRF Header Name</label>
                  <input
                    id="csrf-header-name"
                    type="text"
                    placeholder="X-CSRFToken"
                    value={csrf.headerName}
                    disabled={!origin}
                    autoComplete="off"
                    onChange={(e) => update({ csrfHeaderName: e.target.value })}
                  />
                </div>
                <div className="auth-field">
                  <label htmlFor="csrf-cookie-name">CSRF Cookie Name</label>
                  <input
                    id="csrf-cookie-name"
                    type="text"
                    placeholder="csrftoken"
                    value={csrf.cookieName}
                    disabled={!origin}
                    autoComplete="off"
                    onChange={(e) => update({ csrfCookieName: e.target.value })}
                  />
                </div>
                <div className="auth-field">
                  <label htmlFor="csrf-cookie-value">CSRF Cookie Value</label>
                  {secretField(
                    "csrf-cookie-value",
                    "Enter CSRF Cookie Value",
                    csrf.cookieValue,
                    (e) => update({ csrfCookieValue: e.target.value })
                  )}
                </div>
              </div>
              <label
                className="csrf-switch"
                htmlFor="csrf-hdr-mode"
                style={{ display: "block", margin: "8px 0" }}
              >
                <input
                  id="csrf-hdr-mode"
                  type="checkbox"
                  checked={csrf.headerMode}
                  disabled={!origin}
                  onChange={(e) => update({ csrfHeaderMode: e.target.checked })}
                />{" "}
                Send token and cookie value as headers on every request (GET too)
              </label>
              {csrf.headerMode && (
                <p className="muted small">
                  For servers that read both values from request headers, for example{" "}
                  <code>X-CSRFToken</code> and <code>X-CSRFCookie</code>. Type the cookie header
                  name (for example <code>X-CSRFCookie</code>) in "CSRF Cookie Name". Fresh values
                  are read from the response headers of the same names.
                </p>
              )}
              {!csrf.headerMode && (
              <p className="muted small">
                Added to POST, PUT, PATCH and DELETE requests only (not GET, HEAD or OPTIONS), and
                only to this domain. The token goes in the <code>{csrf.headerName || "X-CSRFToken"}</code>{" "}
                header and the cookie value in the standard Cookie header as{" "}
                <code>{csrf.cookieName || "csrftoken"}=…</code>. Newer values from the server are
                picked up automatically.
              </p>
              )}
            </>
          )}
        </div>

        <p className="muted small" style={{ marginTop: 10 }}>
          Each domain has its own credentials. They are sent only to that domain. Leave empty if
          your APIs are open.
        </p>
      </div>

      <AuthGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} selectedType={auth.type} />
    </div>
  );
}