// Vercel serverless version of the dev-only "/__check" proxy.
// Same request/response format as the Vite plugin, so the frontend stays unchanged.
import dns from "node:dns/promises";
import net from "node:net";

const MAX_BYTES = 50 * 1024 * 1024; // stop reading a body after this
const PREVIEW_BYTES = 1024 * 1024; // only this much is sent back (Vercel responses are capped at ~4.5 MB)
const MAX_TIMEOUT_MS = 25000; // keep below the function's maxDuration (see vercel.json)
const MAX_REDIRECTS = 5;

// Logs go to Vercel's function logs. Off by default; set DEBUG_PROXY=1 to enable.
const DEBUG = process.env.DEBUG_PROXY === "1";
const SECRET_HEADERS = ["authorization", "cookie", "x-csrftoken", "x-csrfcookie", "csrftoken", "x-api-key"];

function maskHeaders(h = {}) {
  const out = {};
  for (const [k, v] of Object.entries(h)) {
    out[k] = SECRET_HEADERS.includes(k.toLowerCase()) ? `xxxx(${String(v).length} chars)` : v;
  }
  return out;
}

// ---------- SSRF protection: never let the proxy reach private/internal addresses ----------
function isPrivateIPv4(ip) {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local + cloud metadata (169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  if (v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb")) return true;
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

async function assertPublic(urlStr) {
  let u;
  try {
    u = new URL(urlStr);
  } catch {
    throw Object.assign(new Error("BAD_URL"), { code: "BAD_URL" });
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw Object.assign(new Error("BAD_PROTOCOL"), { code: "BAD_PROTOCOL" });
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((r) => r.address);
  if (ips.length === 0 || ips.some(isPrivateIp)) {
    throw Object.assign(new Error("BLOCKED_HOST"), { code: "BLOCKED_HOST" });
  }
}

// ---------- Django debug page summary (for logs only) ----------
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
  const tb = html.match(/<textarea[^>]*id="traceback_area"[^>]*>([\s\S]*?)<\/textarea>/i)?.[1];
  const tail = tb ? decode(tb).trim().split("\n").slice(-14).join("\n") : "";
  return { title, value, where, tail };
}

// ---------- Read the body with a deadline and a size limit ----------
async function readBody(r, deadline) {
  const declared = Number(r.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) {
    try { await r.body?.cancel(); } catch { /* ignore */ }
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
      if (left <= 0) { state = "timeout"; break; }
      let timer;
      const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), left); });
      const next = await Promise.race([reader.read(), timeout]);
      clearTimeout(timer);

      if (next.timeout) { state = "timeout"; break; }
      if (next.done) break;

      bytes += next.value.length;
      if (kept < PREVIEW_BYTES) {
        chunks.push(Buffer.from(next.value));
        kept += next.value.length;
      }
      if (bytes > MAX_BYTES) { state = "toolarge"; break; }
    }
  } catch {
    state = "timeout";
  } finally {
    reader.cancel().catch(() => {});
  }

  const text = Buffer.concat(chunks).subarray(0, PREVIEW_BYTES).toString("utf8");
  return { text, bytes, state };
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return JSON.parse(raw || "{}");
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: "POST_ONLY" }));
  }

  let input;
  try {
    input = await readJsonBody(req);
  } catch {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: "BAD_JSON" }));
  }

  const { method = "GET", url, headers = {}, body, form } = input;
  const timeoutMs = Math.min(Number(input.timeoutMs) || 30000, MAX_TIMEOUT_MS);
  const start = Date.now();
  const deadline = start + timeoutMs;

  if (DEBUG) {
    console.log(">>> SENDING", method, url, "\nheaders:", maskHeaders(headers),
      "\nbody:", body ?? (form ? "[multipart form]" : "(none)"));
  }

  try {
    let payload;
    if (form) {
      const fd = new FormData();
      for (const f of form) {
        if (f.base64 !== undefined) {
          const bytes = Buffer.from(f.base64, "base64");
          fd.append(f.name, new Blob([bytes], { type: f.type || "application/octet-stream" }), f.filename || "file");
        } else {
          fd.append(f.name, f.value);
        }
      }
      payload = fd;
    } else if (!["GET", "HEAD"].includes(method) && body !== undefined) {
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }

    // Send the request, following redirects manually so every hop is checked.
    let currentUrl = url;
    let currentMethod = method;
    let currentPayload = payload;
    let currentHeaders = headers;
    let r;

    for (let hop = 0; ; hop++) {
      await assertPublic(currentUrl);

      const left = deadline - Date.now();
      if (left <= 0) throw Object.assign(new Error("TIMEOUT"), { name: "TimeoutError" });
      const ctrl = new AbortController();
      const headerTimer = setTimeout(() => ctrl.abort(), left);
      try {
        r = await fetch(currentUrl, {
          method: currentMethod,
          headers: currentHeaders,
          body: currentPayload,
          signal: ctrl.signal,
          redirect: "manual",
        });
      } finally {
        clearTimeout(headerTimer);
      }

      const location = r.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(r.status) || !location || hop >= MAX_REDIRECTS) break;

      const next = new URL(location, currentUrl);
      if (next.origin !== new URL(currentUrl).origin) {
        // never forward credentials to another origin
        currentHeaders = Object.fromEntries(
          Object.entries(currentHeaders).filter(([k]) => !SECRET_HEADERS.includes(k.toLowerCase()))
        );
      }
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && currentMethod === "POST")) {
        currentMethod = "GET";
        currentPayload = undefined;
      }
      try { await r.body?.cancel(); } catch { /* ignore */ }
      currentUrl = next.toString();
    }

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

    const setCookie = typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [];

    res.end(
      JSON.stringify({
        status: r.status,
        statusText: r.statusText,
        headers: Object.fromEntries(r.headers.entries()),
        setCookie,
        body: text,
        bytes,
        partial: state === "complete" ? null : state,
        time: Date.now() - start,
      })
    );
  } catch (e) {
    const timedOut = e.name === "AbortError" || e.name === "TimeoutError";
    const code = timedOut ? "TIMEOUT" : e.code || e.cause?.code || e.message;
    if (DEBUG) console.log("<<< ERROR", code);
    res.end(JSON.stringify({ error: code, time: Date.now() - start }));
  }
}