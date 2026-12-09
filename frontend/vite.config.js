import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// "/__check" proxy: the browser cannot set the Cookie header or ignore CORS,
// so this small Node code sends the API request for the app (npm run dev only).

// DEV / internal test servers only: accept self-signed or expired HTTPS certificates.
// Start with:  INSECURE_TLS=1 npm run dev      (PowerShell: $env:INSECURE_TLS=1; npm run dev)
if (process.env.INSECURE_TLS === "1") {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
}

// A response bigger than this is not read completely (Postman stops at 50 MB too).
const MAX_BYTES = 50 * 1024 * 1024;
// Only this much of a big body is sent back to the browser for display.
const PREVIEW_BYTES = 1024 * 1024;

// DEBUG: print what the proxy sends and what the server answers (terminal only).
// Secrets (token / cookie / csrf) are hidden in the log, so it is safe to copy and share.
// Turn off:  DEBUG_PROXY=0 npm run dev   (PowerShell: $env:DEBUG_PROXY=0; npm run dev)
const DEBUG = process.env.DEBUG_PROXY !== "0";
const SECRET_HEADERS = ["authorization", "cookie", "x-csrftoken", "x-csrfcookie", "csrftoken", "x-api-key"];

function maskHeaders(h = {}) {
  const out = {};
  for (const [k, v] of Object.entries(h)) {
    out[k] = SECRET_HEADERS.includes(k.toLowerCase())
      ? `xxxx(${String(v).length} chars)`
      : v;
  }
  return out;
}


// DEBUG: a Django debug page is 60 KB of HTML. Print only the useful part:
// exception type, message, file/line, and the last lines of the traceback.
function summarizeDjangoError(html) {
  const decode = (t) =>
    t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const clean = (t) => (t ? decode(t.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : "");
  const title = clean(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]);
  if (!title) return null;
  const value = clean(
    html.match(/class="exception_value">([\s\S]*?)<\/pre>/i)?.[1] ||
      html.match(/Exception Value:<\/th>\s*<td>([\s\S]*?)<\/td>/i)?.[1]
  );
  const where = clean(html.match(/Exception Location:<\/th>\s*<td>([\s\S]*?)<\/td>/i)?.[1]);
  // plain-text traceback is inside a <textarea> at the bottom of the Django debug page
  const tb = html.match(/<textarea[^>]*id="traceback_area"[^>]*>([\s\S]*?)<\/textarea>/i)?.[1];
  const tail = tb ? decode(tb).trim().split("\n").slice(-14).join("\n") : "";
  return { title, value, where, tail };
}

/**
 * Read the response body with a deadline and a size limit.
 * state: "complete" | "timeout" (server kept sending / stopped) | "toolarge"
 */
async function readBody(r, deadline) {
  const declared = Number(r.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    try {
      await r.body?.cancel();
    } catch {
      /* ignore */
    }
    return { text: "", bytes: declared, state: "toolarge" };
  }

  const reader = r.body?.getReader();
  if (!reader) return { text: "", bytes: 0, state: "complete" };

  const chunks = [];
  let kept = 0;
  let bytes = 0;
  let state = "complete";

  try {
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) {
        state = "timeout";
        break;
      }
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timeout: true }), left);
      });
      const next = await Promise.race([reader.read(), timeout]);
      clearTimeout(timer);

      if (next.timeout) {
        state = "timeout";
        break;
      }
      if (next.done) break;

      bytes += next.value.length;
      if (kept < PREVIEW_BYTES) {
        chunks.push(Buffer.from(next.value));
        kept += next.value.length;
      }
      if (bytes > MAX_BYTES) {
        state = "toolarge";
        break;
      }
    }
  } catch {
    state = "timeout"; // the connection broke while the body was coming
  } finally {
    reader.cancel().catch(() => {});
  }

  const text = Buffer.concat(chunks).subarray(0, PREVIEW_BYTES).toString("utf8");
  return { text, bytes, state };
}

/** (req, res) handler for POST /__check */
async function handleCheck(req, res) {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: "POST_ONLY" }));
  }

  let raw = "";
  for await (const chunk of req) raw += chunk;

  let input;
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: "BAD_JSON" }));
  }

  const { method, url, headers = {}, body, form, timeoutMs = 30000 } = input;
  const start = Date.now();
  const deadline = start + timeoutMs;

  if (DEBUG) {
    console.log(
      "\n>>> SENDING",
      method,
      url,
      "\nheaders:",
      maskHeaders(headers),
      "\nbody:",
      body ?? (form ? "[multipart form]" : "(none)")
    );
  }

  try {
    let payload;

    if (form) {
      // multipart form: fields and files sent from the browser
      const fd = new FormData();
      for (const f of form) {
        if (f.base64 !== undefined) {
          const bytes = Buffer.from(f.base64, "base64");
          fd.append(
            f.name,
            new Blob([bytes], { type: f.type || "application/octet-stream" }),
            f.filename || "file"
          );
        } else {
          fd.append(f.name, f.value);
        }
      }
      payload = fd;
    } else if (!["GET", "HEAD"].includes(method) && body !== undefined) {
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }

    // Stage 1: wait for the response headers (no headers in time = TIMEOUT).
    const ctrl = new AbortController();
    const headerTimer = setTimeout(() => ctrl.abort(), timeoutMs);
    let r;
    try {
      r = await fetch(url, { method, headers, body: payload, signal: ctrl.signal });
    } finally {
      clearTimeout(headerTimer);
    }

    // Stage 2: read the body. A slow or huge body is a partial response, not "unreachable".
    const { text, bytes, state } = await readBody(r, deadline);

    if (DEBUG && r.status >= 400) {
      const d = /<title>/i.test(text) ? summarizeDjangoError(text) : null;
      if (d) {
        console.log("<<< RESPONSE", r.status, r.statusText);
        console.log("ERROR   :", d.title);
        if (d.value) console.log("MESSAGE :", d.value);
        if (d.where) console.log("LOCATION:", d.where);
        if (d.tail) console.log("TRACEBACK (last lines):\n" + d.tail);
      } else {
        console.log("<<< RESPONSE", r.status, r.statusText, "\n" + text.slice(0, 1500));
      }
    }

    // Several Set-Cookie headers are merged in r.headers, so read them as a list (Node 18.14+).
    const setCookie = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];

    res.end(
      JSON.stringify({
        status: r.status,
        statusText: r.statusText,
        headers: Object.fromEntries(r.headers.entries()),
        setCookie,
        body: text,
        bytes,
        partial: state === "complete" ? null : state, // "timeout" | "toolarge" | null
        time: Date.now() - start,
      })
    );
  } catch (e) {
    const timedOut = e.name === "AbortError" || e.name === "TimeoutError";
    if (DEBUG) console.log("<<< ERROR", timedOut ? "TIMEOUT" : e.cause?.code || e.message);
    res.end(
      JSON.stringify({
        error: timedOut ? "TIMEOUT" : e.cause?.code || e.message,
        time: Date.now() - start,
      })
    );
  }
}

// Dev server: /__check is answered by handleCheck
function apiCheckerProxy() {
  return {
    name: "api-checker-proxy",
    configureServer(server) {
      server.middlewares.use("/__check", handleCheck);
    },
  };
}

export default defineConfig({
  plugins: [react(), apiCheckerProxy()],
  server: { port: 5173 },
});