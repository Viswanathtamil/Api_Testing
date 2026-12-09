// Default scheme used when the person pastes only the raw token.
// Your Django backend uses Knox, which expects:  Authorization: Token <token>
// For APIs that expect "Bearer", either type "Bearer <token>" in the token box,
// or change this one line to "Bearer".
const DEFAULT_SCHEME = "Token";

/* ------------------------------------------------------------------ */
/* Authentication types (used by the "Authentication Type" dropdown)   */
/* ------------------------------------------------------------------ */
/*
 * Each type has:
 *   key, label   -> dropdown option
 *   fields       -> inputs to show for this type (drives the dynamic form)
 *   use          -> lines for the Auth guide popup
 *   example      -> header example(s) for the Auth guide popup
 * The first 5 keys are unchanged, so stored data keeps working.
 */
export const AUTH_TYPES = [
  {
    key: "none",
    label: "No Auth",
    fields: [],
    use: [
      "Use this when the API does not need authentication.",
      'For Django Session auth, choose "Cookie / Session" instead.',
    ],
    example: null,
  },
  {
    key: "token",
    label: "Token (Knox / DRF)",
    fields: [{ id: "token", label: "Token", type: "password", ph: "your_token" }],
    use: [
      "Django REST Framework Token or Knox Token authentication.",
      'Enter the token only. The app adds the "Token" prefix.',
    ],
    example: "Authorization: Token your_token",
  },
  {
    key: "bearer",
    label: "Bearer Token",
    fields: [{ id: "token", label: "Access token", type: "password", ph: "your_access_token" }],
    use: [
      "Any API that expects a Bearer token.",
      'Enter the access token only. The app adds "Bearer".',
    ],
    example: "Authorization: Bearer your_access_token",
  },
  {
    key: "basic",
    label: "Basic Auth",
    fields: [
      { id: "username", label: "Username", type: "text" },
      { id: "password", label: "Password", type: "password" },
    ],
    use: [
      "API needs a username and password.",
      "The app builds the Base64 header for you.",
    ],
    example: "Authorization: Basic base64(username:password)",
  },
  {
    key: "apikey",
    label: "API Key (Header)",
    fields: [
      { id: "headerName", label: "Header name", type: "text", ph: "X-API-Key" },
      { id: "token", label: "API key", type: "password" },
    ],
    use: [
      "API needs an API key in a header.",
      "Enter the key and the exact header name the API expects.",
    ],
    example: "X-API-Key: your_api_key",
  },
  {
    key: "oauth2",
    label: "OAuth 2.0",
    fields: [
      { id: "tokenUrl", label: "Token URL", type: "text", ph: "https://server/oauth/token", optional: true },
      { id: "clientId", label: "Client ID", type: "text", optional: true },
      { id: "clientSecret", label: "Client Secret", type: "password", optional: true },
      { id: "scope", label: "Scope (optional)", type: "text", optional: true },
      { id: "token", label: "Access token", type: "password", ph: 'Paste, or use "Get token"' },
    ],
    action: { id: "getToken", label: "Get token (client credentials)" },
    use: [
      "Use when the API is protected by OAuth 2.0.",
      'Paste an access token, or fill Token URL, Client ID and Client Secret and click "Get token".',
      "The token request goes from the browser, so the OAuth server must allow CORS.",
    ],
    example: "Authorization: Bearer your_access_token",
  },
  {
    key: "jwt",
    label: "JWT Authentication",
    fields: [
      { id: "prefix", label: "Prefix", type: "text", ph: "Bearer or JWT", optional: true },
      { id: "token", label: "JWT access token", type: "password", ph: "eyJhbGciOi..." },
    ],
    use: [
      'SimpleJWT uses the prefix "Bearer". Older django-rest-framework-jwt uses "JWT".',
      "Paste the access token, not the refresh token.",
    ],
    example: "Authorization: Bearer eyJhbGciOi...",
  },
  {
    key: "session",
    label: "Cookie / Session Authentication",
    fields: [
      { id: "sessionId", label: "Session ID (sessionid cookie)", type: "password" },
      { id: "csrf", label: "CSRF token (X-CSRFToken)", type: "password", optional: true },
    ],
    use: [
      "Django Session Authentication.",
      "CSRF token is needed for POST, PUT, PATCH and DELETE.",
      "Browsers do not let JavaScript set the Cookie header. Send these through your Django backend or proxy.",
    ],
    example: "Cookie: sessionid=abc123\nX-CSRFToken: your_csrf_token",
    browserBlocked: true,
  },
];

/** Empty credentials object for a given type. */
export function emptyAuth(type = "token") {
  return {
    type,
    token: "",
    username: "",
    password: "",
    headerName: "X-API-Key",
    // new fields (OAuth 2.0, JWT, Session)
    prefix: "Bearer",
    tokenUrl: "",
    clientId: "",
    clientSecret: "",
    scope: "",
    sessionId: "",
    csrf: "",
    // CSRF configuration (separate from the auth type, works with any of them)
    csrfEnabled: false,
    csrfToken: "",
    csrfCookieName: "csrftoken", // name of the CSRF cookie
    csrfCookieValue: "",
    csrfHeaderName: "X-CSRFToken",
    // true = send the token AND the cookie value as plain headers, on EVERY method (GET too).
    // For servers that read X-CSRFToken + X-CSRFCookie headers instead of the Cookie header.
    csrfHeaderMode: false,
  };
}

/** True when the object has everything its type needs. */
export function hasCredentials(auth) {
  if (!auth || typeof auth !== "object") return false;
  switch (auth.type) {
    case "token":
    case "bearer":
    case "oauth2":
    case "jwt":
      return !!cleanToken(auth.token);
    case "basic":
      return !!auth.username;
    case "apikey":
      return !!auth.headerName?.trim() && !!auth.token?.trim();
    case "session":
      return !!auth.sessionId?.trim();
    default:
      return false;
  }
}

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

/**
 * Headers for an auth object { type, token, username, password, headerName, ... }.
 * Returns {} when there is nothing to send.
 */
export function buildAuthHeaders(auth, method) {
  if (!hasCredentials(auth)) return {};
  switch (auth.type) {
    case "token":
      return { Authorization: `Token ${cleanToken(auth.token)}` };
    case "bearer":
    case "oauth2":
      return { Authorization: `Bearer ${cleanToken(auth.token)}` };
    case "jwt":
      return { Authorization: `${(auth.prefix || "Bearer").trim()} ${cleanToken(auth.token)}` };
    case "basic":
      return { Authorization: `Basic ${toBase64(`${auth.username}:${auth.password || ""}`)}` };
    case "apikey":
      return { [auth.headerName.trim()]: auth.token.trim() };
    case "session": {
      // NOTE: browsers ignore a manually set "Cookie" header (forbidden header).
      // Here the request goes through the Vite proxy (/__check), so it is sent by Node.
      const h = { Cookie: `sessionid=${auth.sessionId.trim()}` };
      // the legacy session CSRF value is sent on data-changing methods only
      if (auth.csrf?.trim() && (!method || csrfAppliesTo(method))) h["X-CSRFToken"] = auth.csrf.trim();
      return h;
    }
    default:
      return {};
  }
}

/* ------------------------------------------------------------------ */
/* CSRF                                                                */
/* ------------------------------------------------------------------ */

/** Methods that change data. CSRF is added to these only (never to GET, HEAD, OPTIONS). */
const CSRF_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
export function csrfAppliesTo(method) {
  return CSRF_METHODS.includes(String(method || "").toUpperCase());
}

/** True when CSRF is switched on and has a token or a cookie value. */
export function hasCsrf(auth) {
  return (
    !!auth &&
    typeof auth === "object" &&
    !!auth.csrfEnabled &&
    (!!auth.csrfToken?.trim() || !!auth.csrfCookieValue?.trim())
  );
}

/**
 * Name of the CSRF cookie (default "csrftoken", the user can change it).
 * Old saved settings that hold the previous default "X-CSRFCookie" map back to "csrftoken".
 */
export function csrfCookieName(auth) {
  const n = auth?.csrfCookieName?.trim();
  // header mode: this is the name of a REQUEST HEADER (for example X-CSRFCookie), keep it as typed
  if (auth?.csrfHeaderMode) return n || "X-CSRFCookie";
  return !n || n.toLowerCase() === "x-csrfcookie" ? "csrftoken" : n;
}

/** Old name, kept so an old import does not break the page. */
export const csrfCookieHeader = csrfCookieName;

/**
 * CSRF headers for this domain AND this request method:
 *   X-CSRFToken: <token>             (header name is editable)
 *   Cookie: csrftoken=<cookie value> (cookie name is editable)
 * Empty when CSRF is off, or the method is GET / HEAD / OPTIONS.
 */
export function buildCsrfHeaders(auth, method) {
  if (!hasCsrf(auth)) return {};
  const asHeaders = !!auth.csrfHeaderMode;
  // standard mode: data-changing methods only. header mode: every method.
  if (!asHeaders && !csrfAppliesTo(method)) return {};
  const h = {};
  const token = auth.csrfToken?.trim();
  const cookie = auth.csrfCookieValue?.trim();
  if (token) h[(auth.csrfHeaderName || "X-CSRFToken").trim()] = token;
  if (cookie) {
    if (asHeaders) h[csrfCookieName(auth)] = cookie; // e.g. X-CSRFCookie: <value>
    else h.Cookie = `${csrfCookieName(auth)}=${cookie}`;
  }
  return h;
}

/** "a=1; b=2" -> merged by cookie name (later wins), so a cookie is never sent twice. */
export function mergeCookies(...parts) {
  const map = new Map();
  for (const part of parts) {
    for (const piece of String(part || "").split(";")) {
      const i = piece.indexOf("=");
      if (i < 1) continue;
      map.set(piece.slice(0, i).trim(), piece.slice(i + 1).trim());
    }
  }
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}

/**
 * Add `extra` headers to `base` without losing anything:
 *  - Cookie headers are merged into ONE Cookie header (no duplicates)
 *  - any other header the base already has (custom / auth) is kept as it is
 */
export function mergeHeaders(base = {}, extra = {}) {
  const out = { ...base };
  const find = (n) => Object.keys(out).find((k) => k.toLowerCase() === n.toLowerCase());
  for (const [k, v] of Object.entries(extra)) {
    const have = find(k);
    if (k.toLowerCase() === "cookie") out[have || k] = mergeCookies(have ? out[have] : "", v);
    else if (!have) out[k] = v;
  }
  return out;
}

/**
 * Auth headers + CSRF headers together, for one request method.
 * Independent of each other: the auth type does not matter for CSRF and the other way round.
 * If the Session auth type also carries its own CSRF token, the CSRF Configuration wins.
 */
export function buildAllHeaders(auth, method) {
  const out = { ...buildAuthHeaders(auth, method) };
  for (const [k, v] of Object.entries(buildCsrfHeaders(auth, method))) {
    if (k.toLowerCase() === "cookie") {
      const have = Object.keys(out).find((x) => x.toLowerCase() === "cookie");
      out[have || "Cookie"] = mergeCookies(have ? out[have] : "", v);
    } else {
      for (const x of Object.keys(out)) if (x.toLowerCase() === k.toLowerCase()) delete out[x];
      out[k] = v;
    }
  }
  return out;
}

/**
 * The server sends fresh CSRF values in the headers of its responses
 * (X-CSRFToken header / Set-Cookie), and the web app uses the latest ones.
 * AuthContext registers a handler here so the tool can do the same.
 */
let csrfRefreshHandler = null;
export function setCsrfRefreshHandler(fn) {
  csrfRefreshHandler = fn;
}
export function refreshCsrf(origin, patch) {
  if (csrfRefreshHandler && origin && patch) csrfRefreshHandler(origin, patch);
}

/**
 * OAuth 2.0 client-credentials: returns the access token string.
 * Sent through the same Vite proxy (/__check) as every other request,
 * so the browser CORS rules do not apply.
 */
export async function fetchOAuthToken({ tokenUrl, clientId, clientSecret, scope }) {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });
  if (scope) body.set("scope", scope);

  const res = await fetch("/__check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      method: "POST",
      url: tokenUrl,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      timeoutMs: 30000,
    }),
  });
  const out = await res.json();
  if (out.error) throw new Error(`Could not reach the token URL (${out.error})`);
  let json = {};
  try {
    json = JSON.parse(out.body || "{}");
  } catch {
    /* not JSON */
  }
  if (out.status < 200 || out.status >= 300 || !json.access_token) {
    throw new Error(json.error_description || json.error || `HTTP ${out.status}`);
  }
  return json.access_token;
}

/* ------------------------------------------------------------------ */
/* Existing helpers (unchanged)                                        */
/* ------------------------------------------------------------------ */

/** Remove a leading "Bearer " or "Token " and whitespace. */
export function cleanToken(t) {
  return (t || "").trim().replace(/^(bearer|token)\s+/i, "");
}

/**
 * Value for the Authorization header.
 * Keeps Basic/Bearer/Digest/Token as typed, otherwise adds the default scheme.
 */
export function authHeader(t) {
  const raw = (t || "").trim();
  if (/^(basic|bearer|digest|token)\s/i.test(raw)) return raw;
  return `${DEFAULT_SCHEME} ${raw}`;
}

/** Read (not verify) a JWT's expiry so the UI can warn before a 401. */
export function describeToken(raw) {
  const t = cleanToken(raw);
  if (!t) return null;
  const parts = t.split(".");
  if (parts.length !== 3) return { isJwt: false };
  try {
    let b = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    b += "=".repeat((4 - (b.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    if (!payload.exp) return { isJwt: true };
    const ms = payload.exp * 1000 - Date.now();
    return { isJwt: true, expired: ms <= 0, minutesLeft: Math.round(ms / 60000) };
  } catch {
    return { isJwt: false };
  }
}

export function isInsecureUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(x.hostname);
  } catch {
    return false;
  }
}

export function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export function hostOfUrl(u) {
  try {
    return new URL(u).host;
  } catch {
    return "";
  }
}