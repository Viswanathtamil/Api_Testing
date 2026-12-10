import {
  authHeader,
  buildAllHeaders,
  csrfAppliesTo,
  csrfCookieName,
  mergeHeaders,
  refreshCsrf,
  sameOrigin,
} from "./token.js";
import { validateRequest, classifyServerError } from "./ValidateRequest.js";

const TIMEOUT_MS = 30000;

// Django checks the Origin / Referer header on POST, PUT, PATCH, DELETE (CSRF check over HTTPS).
// Postman/browser send it automatically, but the Node proxy (/__check) sends NONE, so Django
// answers 403 "Referer checking failed - no Referer". We add the origin the backend already trusts.
// Change it in .env:  VITE_TRUSTED_ORIGIN=https://your-allowed-origin
const TRUSTED_ORIGIN = (
  import.meta.env.VITE_TRUSTED_ORIGIN ?? "https://d5cf5ocd4hyc5.cloudfront.net"
).replace(/\/$/, "");

// This backend (Django middleware) wants the CSRF cookie value in a request header named
// X-CSRFCookie (Postman sends exactly that), NOT in a header called "csrftoken".
// In header mode, a cookie name left as "csrftoken" is therefore sent / read as X-CSRFCookie.
// Another backend? Set VITE_CSRF_COOKIE_HEADER in .env (empty = no renaming).
const COOKIE_HEADER = import.meta.env.VITE_CSRF_COOKIE_HEADER ?? "X-CSRFCookie";
function csrfCookieHeader(auth) {
  const name = csrfCookieName(auth);
  return auth.csrfHeaderMode && COOKIE_HEADER && name.toLowerCase() === "csrftoken"
    ? COOKIE_HEADER
    : name;
}

// Turn a technical error code into a clear message.
// The proxy (vite.config.js) sends one of these codes in "out.error".
function explainError(code, url) {
  const secs = TIMEOUT_MS / 1000;
  switch (code) {
    // Server accepted the connection and started answering, but the body never finished.
    case "TIMEOUT_BODY":
      return (
        `The server answered, but the response did not finish within ${secs} seconds. ` +
        "The server is running. This endpoint is very slow or returns a very large response " +
        "(for example a full report). Try adding filters or a smaller date range, " +
        "or ask the backend team to add paging."
      );
    // Response is bigger than the checker is allowed to read.
    case "RESPONSE_TOO_LARGE":
      return (
        "The server answered, but the response is too large to display here " +
        "(the same URL shows \"Maximum response size reached\" in Postman). " +
        "The API is working. Use filters or paging to get a smaller response."
      );
    // Nothing came back at all (not even headers).
    case "TIMEOUT":
      return (
        `No response from the server after ${secs} seconds. ` +
        "Either the server is down, or this endpoint takes longer than " +
        `${secs} seconds to start answering (a heavy report, for example). ` +
        "Open the same URL in Postman to see which one it is."
      );
    case "ECONNREFUSED":
      return `Connection refused. Nothing is running at ${url}. Start the server and check the port number.`;
    case "ENOTFOUND":
      return "Host name not found. Check the server address for a typing mistake.";
    case "ECONNRESET":
      return "The server closed the connection unexpectedly.";
    case "CERT_HAS_EXPIRED":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
      return (
        "HTTPS certificate problem on the server (" +
        code +
        "). For an internal test server, start the app with INSECURE_TLS=1 (see vite.config.js)."
      );
    default:
      return "Could not reach the server (" + code + "). Check that the address is correct and the server is running.";
  }
}

// The server DID answer (we have a status code) but the body was not read completely.
function explainPartial(partial, status, bytes) {
  const mb = bytes ? `${(bytes / 1048576).toFixed(1)} MB` : "an unknown amount";
  if (partial === "toolarge") {
    return (
      `The server answered with status ${status}, but the response is very large (${mb}). ` +
      "The API is working. It is too big to load completely here, so only the first part is shown. " +
      'Postman also stops with "Maximum response size reached" for this kind of response. ' +
      "Use filters or paging to get a smaller response."
    );
  }
  return (
    `The server answered with status ${status}, but it did not finish sending the response ` +
    `within ${TIMEOUT_MS / 1000} seconds (${mb} received so far). The server is running. ` +
    "This endpoint is slow or returns a very large response (a full report, for example). " +
    "Use filters or a smaller date range."
  );
}

/** Same server (host name), port may differ: vbhcapi.vsolv.net:1000 and :1001. */
function sameHost(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.protocol === y.protocol && x.hostname === y.hostname;
  } catch {
    return false;
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/** Value of a cookie (by name) from the proxy's list of Set-Cookie headers. */
function cookieFromSetCookie(list = [], name = "csrftoken") {
  const prefix = `${name.toLowerCase()}=`;
  const sc = list.find((c) => c.trim().toLowerCase().startsWith(prefix));
  if (!sc) return "";
  const pair = sc.split(";")[0];
  return pair.slice(pair.indexOf("=") + 1).trim();
}

/**
 * Build the request and send it through the Vite proxy (/__check),
 * return a simplified response object.
 * Methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS (endpoint.method).
 * CSRF: only for POST, PUT, PATCH, DELETE and only when "Enable CSRF" is on.
 *       Token -> X-CSRFToken header, cookie value -> standard Cookie header (csrftoken=...).
 *       Both are refreshed from the response after every call.
 * SECURITY: a token is attached only to the domain it belongs to:
 *   1. tokens[origin of the request URL]  (per-domain credentials: auth + CSRF)
 *   2. token, only if the URL is the same origin as baseUrl (old behaviour)
 *
 * live = true: `tokens` is a private copy owned by the caller (bulk run). The newest CSRF
 *        values are written into it, so the NEXT request of the same run uses them.
 */
export async function runRequest({
  baseUrl = "",
  endpoint,
  params = [],
  values = {},
  token,
  tokens = {}, // { "https://api.one.com": <string token OR auth object>, ... }
  live = false,
  bodyKind,
  bodyText,
  formValues,
  contentType,
  spec, // parsed spec (SpecContext). Needed for frontend validation
  validate = "warn", // "warn" = check, still send | "block" = do not send if invalid | "off"
  _retried = false, // internal: true on the one automatic CSRF retry
  signal, // optional AbortSignal from the caller (Stop button / per-request timeout)
  timeoutMs, // optional: overrides the default 30 s for this one request
}) {
  // A file copied from Markdown can contain escaped characters such as emp\_ccbs\_mapping.
  // A backslash is never part of a real API path, so remove it: emp_ccbs_mapping.
  let path = endpoint.path.replace(/\\(.)/g, "$1");
  const query = new URLSearchParams();
  let headers = {};

  for (const p of params) {
    const v = values[`${p.in}:${p.name}`];
    if (v === undefined || v === "") continue;
    if (p.in === "path") path = path.replace(`{${p.name}}`, encodeURIComponent(v));
    else if (p.in === "query") query.append(p.name, v);
    else if (p.in === "header") headers[p.name] = v;
  }

  // Frontend validation against the spec (types, required fields, formats) BEFORE sending.
  let validationErrors = [];
  if (spec && validate !== "off") {
    try {
      validationErrors = validateRequest(spec, endpoint, {
        params: values,
        body: bodyKind === "form" ? formValues : bodyText,
      });
    } catch {
      validationErrors = []; // a validator bug must never stop a request
    }
    if (validationErrors.length && validate === "block") {
      return { url: path, validationFailed: true, validationErrors, time: 0, tokenSkipped: false };
    }
  }

  const missing = path.match(/\{[^}]+\}/g);
  if (missing) {
    throw new Error(
      `Missing path parameter: ${missing.join(", ")}. Fill it in above, or use a real value (for example /posts/1) in your file.`
    );
  }

  // Absolute URL = the endpoint's own domain. Otherwise use the selected base URL.
  let url = /^https?:\/\//i.test(path) ? path : baseUrl.replace(/\/$/, "") + path;
  const qs = query.toString();
  if (qs) url += (url.includes("?") ? "&" : "?") + qs;

  let tokenSkipped = false;
  let domainAuth = "";
  let authKey = ""; // the key in `tokens` the credentials came from
  try {
    const u = new URL(url);
    authKey = u.origin;
    domainAuth = tokens[u.origin] || ""; // credentials of THIS domain only
    if (!domainAuth) {
      // Same server, other port (e.g. :1000 and :1001 of vbhcapi.vsolv.net) = same login.
      // Without this the request goes out with NO headers and the backend crashes with 500.
      const sibling = Object.keys(tokens).find((k) => {
        try {
          const o = new URL(k);
          return o.protocol === u.protocol && o.hostname === u.hostname && tokens[k];
        } catch {
          return false;
        }
      });
      if (sibling) {
        authKey = sibling;
        domainAuth = tokens[sibling];
      }
    }
  } catch {
    /* url not absolute */
  }
  if (domainAuth && typeof domainAuth === "object") {
    // New style: { type, token, username, ..., csrfEnabled, csrfToken, ... }
    // -> auth header (any of the 8 types), plus CSRF header + Cookie for POST/PUT/PATCH/DELETE.
    // Custom headers set above are kept, and there is only ONE Cookie header.
    headers = mergeHeaders(headers, buildAllHeaders(domainAuth, endpoint.method));
  } else {
    // Old style: plain string token
    const useToken = domainAuth || (token && baseUrl && (sameOrigin(url, baseUrl) || sameHost(url, baseUrl)) ? token : "");
    if (useToken) headers["Authorization"] = authHeader(useToken);
    else if (token) tokenSkipped = true; // different host: never leak the token
  }

  // Nothing at all attached? Then the backend will answer 401/403/500. Tell the user why.
  const noCredentials = Object.keys(headers).length === 0 && !domainAuth;

  // Header mode: send the CSRF cookie value under the header name the backend reads.
  if (domainAuth && typeof domainAuth === "object" && domainAuth.csrfEnabled) {
    const want = csrfCookieHeader(domainAuth);
    const oldKey = Object.keys(headers).find((h) => h.toLowerCase() === csrfCookieName(domainAuth).toLowerCase());
    if (oldKey && want.toLowerCase() !== oldKey.toLowerCase()) {
      headers[want] = headers[oldKey];
      delete headers[oldKey];
    }
  }

  // CSRF-protected request: the backend also wants an Origin + Referer it trusts.
  if (domainAuth && typeof domainAuth === "object" && domainAuth.csrfEnabled && TRUSTED_ORIGIN) {
    const has = (n) => Object.keys(headers).some((h) => h.toLowerCase() === n);
    if (!has("origin")) headers["Origin"] = TRUSTED_ORIGIN;
    if (!has("referer")) headers["Referer"] = TRUSTED_ORIGIN + "/";
  }

  // What we ask the proxy to send
  const limit = timeoutMs > 0 ? timeoutMs : TIMEOUT_MS;
  const proxyInput = { method: endpoint.method, url, headers, timeoutMs: limit };
  let sentBodyText = ""; // the body as text, so the Request tab can show what was really sent

  if (!["GET", "HEAD"].includes(endpoint.method)) {
    if (bodyKind === "form") {
      const entries = Object.entries(formValues || {}).filter(
        ([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)
      );
      if ((contentType || "").includes("multipart")) {
        // Do NOT set Content-Type: the proxy adds the multipart boundary itself.
        const form = [];
        for (const [k, v] of entries) {
          const list = Array.isArray(v) ? v : [v];
          for (const item of list) {
            if (typeof File !== "undefined" && item instanceof File) {
              form.push({
                name: k,
                filename: item.name,
                type: item.type,
                base64: await fileToBase64(item),
              });
            } else {
              form.push({ name: k, value: String(item) });
            }
          }
        }
        proxyInput.form = form;
        const shown = (x) => (typeof File !== "undefined" && x instanceof File ? `[file] ${x.name}` : x);
        sentBodyText = JSON.stringify(
          Object.fromEntries(entries.map(([k, v]) => [k, Array.isArray(v) ? v.map(shown) : shown(v)])),
          null,
          2
        );
      } else {
        const u = new URLSearchParams();
        for (const [k, v] of entries) u.append(k, v);
        proxyInput.body = u.toString();
        sentBodyText = proxyInput.body;
        const hasType = Object.keys(headers).some((h) => h.toLowerCase() === "content-type");
        if (!hasType) headers["Content-Type"] = "application/x-www-form-urlencoded";
      }
    } else if (bodyText && bodyText.trim()) {
      // Keep a Content-Type the user set as a header parameter.
      const hasType = Object.keys(headers).some((h) => h.toLowerCase() === "content-type");
      if (!hasType) headers["Content-Type"] = contentType || "application/json";
      proxyInput.body = bodyText;
      sentBodyText = bodyText;
    }
  }

  // Stop requests that never answer, so the UI does not wait forever.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limit + 3000);
  // Caller can cancel (Stop button, per-request timeout): abort the real fetch.
  let abortedByCaller = false;
  const onCallerAbort = () => {
    abortedByCaller = true;
    controller.abort();
  };
  if (signal) {
    if (signal.aborted) onCallerAbort();
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);

  try {
    const proxyRes = await fetch("/__check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(proxyInput),
      signal: controller.signal,
    });

    let out;
    try {
      out = await proxyRes.json();
    } catch {
      return {
        url,
        error: true,
        time: elapsed(),
        tokenSkipped,
        message:
          "The checker proxy did not answer. Make sure you started the app with npm run dev " +
          "and that vite.config.js contains the apiCheckerProxy plugin.",
      };
    }

    // The target server could not be reached
    if (out.error) {
      return {
        url,
        error: true,
        time: out.time ?? elapsed(),
        tokenSkipped,
        message: explainError(out.error, url),
      };
    }

    // Rules 5 + 6: after EVERY response, check whether the CSRF token / CSRF cookie /
    // session cookie changed, and store the newest values for the next request.
    if (
      domainAuth &&
      typeof domainAuth === "object" &&
      (domainAuth.csrfEnabled || domainAuth.type === "session")
    ) {
      const lower = {};
      for (const [k, val] of Object.entries(out.headers || {})) lower[k.toLowerCase()] = String(val);

      const patch = {};
      if (domainAuth.csrfEnabled) {
        const newToken = lower[(domainAuth.csrfHeaderName || "X-CSRFToken").trim().toLowerCase()];
        const cName = csrfCookieHeader(domainAuth);
        // header mode: the server sends the cookie value in a RESPONSE HEADER (e.g. X-CSRFCookie)
        const newCookie = domainAuth.csrfHeaderMode
          ? lower[cName.toLowerCase()] || ""
          : cookieFromSetCookie(out.setCookie, cName);
        if (newToken) patch.csrfToken = newToken;
        if (newCookie) {
          patch.csrfCookieValue = newCookie;
          // Django: the header token normally equals the cookie value.
          //  - token box EMPTY (first time): fill it from the cookie the server just sent
          //  - server rotated only the cookie: keep the header token in step so the pair stays valid
          if (!newToken && !domainAuth.csrfHeaderMode && (!domainAuth.csrfToken || domainAuth.csrfToken === domainAuth.csrfCookieValue)) {
            patch.csrfToken = newCookie;
          }
        }
      }
      if (domainAuth.type === "session") {
        const newSession = cookieFromSetCookie(out.setCookie, "sessionid");
        if (newSession) patch.sessionId = newSession;
      }
      // only keep values that really changed
      for (const k of Object.keys(patch)) if (patch[k] === domainAuth[k]) delete patch[k];

      if (Object.keys(patch).length) {
        try {
          const o = authKey || new URL(url).origin;
          const merged = { ...domainAuth, ...patch };
          // 1) the NEXT request of this bulk run uses the new values
          if (live) tokens[o] = merged;
          // 2) the screen (AuthContext) shows the new values
          refreshCsrf(o, patch);
          // 3) a stale CSRF token gives 403: retry ONCE with the fresh values the server just sent
          if (
            out.status === 403 &&
            domainAuth.csrfEnabled &&
            (csrfAppliesTo(endpoint.method) || domainAuth.csrfHeaderMode) &&
            !_retried
          ) {
            const retry = await runRequest({
              baseUrl,
              endpoint,
              params,
              values,
              token,
              tokens: live ? tokens : { ...tokens, [o]: merged },
              live,
              bodyKind,
              bodyText,
              formValues,
              contentType,
              _retried: true,
              signal,
              timeoutMs,
            });
            return { ...retry, validationErrors }; // the retry did not validate, keep the first result
          }
        } catch {
          /* ignore */
        }
      }
    }

    // The target server answered (any status code)
    const raw = out.body ?? "";
    let data = raw;
    if (!out.partial) {
      try {
        data = JSON.parse(raw);
      } catch {
        /* not JSON - keep as text */
      }
    }

    let notice = out.partial ? explainPartial(out.partial, out.status, out.bytes) : "";
    let noCredNotice = "";
    if (noCredentials && out.status >= 400) {
      let host = url;
      try {
        host = new URL(url).origin;
      } catch {
        /* keep url */
      }
      noCredNotice =
        `This request was sent WITHOUT any token or CSRF values, because none are saved for ${host}. ` +
        "Add the credentials for this domain (host and port), then run again. " +
        "The error below is a result of that, not a real API problem.";
    }
    if (out.status === 403 && /(referer|origin) checking failed/i.test(raw)) {
      notice =
        "CSRF check failed because of the Origin/Referer header, not the token. " +
        "Set VITE_TRUSTED_ORIGIN in .env to an origin the backend trusts, then restart npm run dev.";
    } else if (out.status === 403 && /csrf/i.test(raw)) {
      notice =
        "CSRF check failed. The CSRF token or cookie value is wrong or expired. " +
        "Copy fresh values from the browser (DevTools > Network > a request) and paste them in CSRF Configuration.";
    }

    // Django debug page: show the exception instead of 60 KB of HTML
    if (out.status >= 500 && /<title>/i.test(raw)) {
      const decode = (s) =>
        s
          .replace(/&#x27;|&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&");
      const clean = (s) => (s ? decode(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : "");
      const title = clean(raw.match(/<title>([\s\S]*?)<\/title>/i)?.[1]);
      const value = clean(
        raw.match(/class="exception_value">([\s\S]*?)<\/pre>/i)?.[1] ||
          raw.match(/Exception Value:<\/th>\s*<td>([\s\S]*?)<\/td>/i)?.[1]
      );
      if (title) {
        const csrfHint = /csrf/i.test(value)
          ? " The error mentions CSRF: check that CSRF Token and CSRF Cookie Value are filled for THIS domain (" +
            (() => {
              try {
                return new URL(url).host;
              } catch {
                return "";
              }
            })() +
            ")."
          : "";
        notice = `Server crashed: ${title}${value ? " | " + value : ""}.${csrfHint}`;
      }
    }

    // Server-side error, labelled (duplicate / auth / not_found / validation / server)
    const serverError = classifyServerError(out.status, data);
    if (serverError && (!serverError.message || /^\s*</.test(serverError.message))) {
      serverError.message = notice || `${out.status} ${out.statusText || ""}`.trim(); // HTML page -> readable text
    }

    return {
      url,
      status: out.status,
      statusText: out.statusText,
      ok: out.status >= 200 && out.status < 300,
      time: out.time ?? elapsed(),
      headers: out.headers || {},
      data,
      tokenSkipped,
      bytes: out.bytes ?? 0,
      sentHeaders: { ...headers }, // what was really sent (auth, CSRF, Cookie ...)
      // ResponseViewer "Request" tab reads this: headers + body that were really sent
      request: { method: endpoint.method, url, headers: { ...headers }, body: sentBodyText, bodyKind },
      csrfRetried: _retried,
      partial: out.partial || null, // "timeout" | "toolarge" | null
      notice: noCredNotice ? (notice ? noCredNotice + " " + notice : noCredNotice) : notice,
      validationErrors, // frontend: what is wrong with the data BEFORE sending
      serverError, // backend: what the server complained about (or null)
    };
  } catch (err) {
    const timedOut = err.name === "AbortError";
    return {
      url,
      error: true,
      time: elapsed(),
      tokenSkipped,
      cancelled: abortedByCaller,
      message: abortedByCaller
        ? "Request cancelled."
        : timedOut
        ? explainError("TIMEOUT", url)
        : "The checker proxy is not reachable. Make sure npm run dev is running.",
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  }
}