import { useMemo, useState } from "react";

/**
 * ResponseViewer
 * Layout: method + path + status pill, three stat cards (time, size, assertions),
 * tabs (Response, Request, Headers, Assertions, Logs).
 *
 * Props:
 *   result    object returned by runRequest()
 *   endpoint  the endpoint object (used for method and path)
 *
 * It accepts common field names from runRequest:
 *   status, statusText, time|duration|ms, size, headers, data|json|body|text,
 *   url, method, request: { method, url, headers, body }, logs
 */

// What each method should do (from the HTTP methods table)
const EXPECTED_STATUS = {
  GET: [200],
  POST: [200, 201, 202, 204],
  PUT: [200, 201, 204],
  PATCH: [200, 204],
  DELETE: [200, 202, 204],
  HEAD: [200],
  OPTIONS: [200, 204],
};
const HAS_BODY = { GET: false, POST: true, PUT: true, PATCH: true, DELETE: false, HEAD: false, OPTIONS: false };

const METHOD_INFO = {
  GET: { use: "Retrieve a resource or list", body: false, safe: true, idem: "Yes" },
  POST: { use: "Create a new resource", body: true, safe: false, idem: "No" },
  PUT: { use: "Replace an existing resource", body: true, safe: false, idem: "Yes" },
  PATCH: { use: "Partially update a resource", body: true, safe: false, idem: "Sometimes" },
  DELETE: { use: "Remove a resource", body: false, safe: false, idem: "Yes" },
  HEAD: { use: "Retrieve headers only", body: false, safe: true, idem: "Yes" },
  OPTIONS: { use: "Discover supported methods", body: false, safe: true, idem: "Yes" },
};

const STATUS_TEXT = {
  200: "OK", 201: "Created", 202: "Accepted", 204: "No Content",
  301: "Moved Permanently", 302: "Found", 304: "Not Modified",
  400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found",
  405: "Method Not Allowed", 409: "Conflict", 422: "Unprocessable Entity",
  429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway",
  503: "Service Unavailable",
};

const TABS = [
  ["response", "Response"],
  ["request", "Request"],
  ["headers", "Headers"],
  ["assertions", "Assertions"],
  ["logs", "Logs"],
];

/* ---------- helpers ---------- */

function formatSize(bytes) {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function normalizeHeaders(h) {
  if (!h) return {};
  if (typeof Headers !== "undefined" && h instanceof Headers) return Object.fromEntries(h.entries());
  if (Array.isArray(h)) return Object.fromEntries(h);
  if (typeof h === "string") {
    return Object.fromEntries(
      h.split("\n").filter(Boolean).map((l) => {
        const i = l.indexOf(":");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      })
    );
  }
  return h;
}

const getHeader = (headers, name) =>
  Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];

const maskAuth = (v) => String(v).replace(/^(Bearer\s+).+$/i, "$1••••••••");

function toText(v) {
  if (v == null) return undefined;
  return typeof v === "string" ? v : JSON.stringify(v, null, 2);
}

function normalize(result, endpoint) {
  if (!result) return null;
  const method = String(result.request?.method || endpoint?.method || result.method || "GET").toUpperCase();
  const url = result.url || result.request?.url || "";
  const path = endpoint?.path || url.replace(/^https?:\/\/[^/]+/, "") || "/";
  const status = result.status ?? null;
  const statusText = result.statusText || STATUS_TEXT[status] || "";
  const ms = result.time ?? result.duration ?? result.durationMs ?? result.elapsed ?? result.ms ?? null;
  const headers = normalizeHeaders(result.headers);

  // runRequest returns result.data: an object or array for JSON, a string for plain text
  const raw = typeof result.data === "string" ? result.data : undefined;
  let parsed = typeof result.data === "string" ? undefined : result.data;
  if (parsed === undefined && raw && raw.trim()) {
    try { parsed = JSON.parse(raw); } catch { /* plain text */ }
  }

  const pretty = parsed !== undefined ? JSON.stringify(parsed, null, 2) : raw ?? "";
  const size = result.size ?? new Blob([raw ?? (parsed !== undefined ? JSON.stringify(parsed) : "")]).size;

  const reqBody = toText(result.request?.body ?? result.requestBody);
  const reqHeaders = normalizeHeaders(result.request?.headers ?? result.requestHeaders);
  const knownRequest = result.request !== undefined || result.requestBody !== undefined;
  let sentEmpty = false;
  if (knownRequest) {
    if (!reqBody || !reqBody.trim()) sentEmpty = true;
    else {
      try {
        const o = JSON.parse(reqBody);
        sentEmpty = !!o && typeof o === "object" && Object.keys(o).length === 0;
      } catch { /* not JSON */ }
    }
  }

  return {
    method, url, path, status, statusText, ms, headers,
    isJson: parsed !== undefined, parsed, raw: raw ?? "", pretty, size,
    reqBody, reqHeaders, knownRequest, logs: result.logs,
    ok: result.ok, tokenSkipped: !!result.tokenSkipped,
    reqBodyKind: result.request?.bodyKind, sentEmpty,
  };
}

// A plain sentence that explains what this status means for this method
function describeOutcome(i) {
  const m = i.method, s = i.status;
  const obj = i.parsed && typeof i.parsed === "object" && !Array.isArray(i.parsed) ? i.parsed : null;
  const id = obj?.id !== undefined ? obj.id : undefined;
  const count = Array.isArray(i.parsed) ? i.parsed.length : null;
  const res = (tone, text) => ({ tone, text });

  if (s == null) return res("bad", "No response from the server.");
  if (s === 401 || s === 403) return res("bad", "The server refused the request. Check your auth token.");
  if (s === 404) {
    if (m === "PUT" || m === "PATCH") return res("bad", "Nothing to update: that resource does not exist.");
    if (m === "DELETE") return res("bad", "Nothing to delete: that resource does not exist.");
    return res("bad", "Resource not found. Check the path or id.");
  }
  if (s === 405) return res("bad", `The server does not allow ${m} on this path.`);
  if (s === 400 || s === 422) return res("bad", "The server rejected the data you sent. Check the request body.");
  if (s === 409) return res("bad", "Conflict with the current state of the resource.");
  if (s === 429) return res("bad", "Too many requests. Wait a moment and try again.");
  if (s >= 500) return res("bad", "Server error. Try again later or check the server logs.");
  if (s < 200 || s >= 300) return res("warn", `Unexpected status ${s}.`);

  const idText = id !== undefined ? ` (id ${id})` : "";
  switch (m) {
    case "GET":
      if (count !== null) return res("ok", `Returned a list of ${count} item${count === 1 ? "" : "s"}.`);
      if (obj) return res("ok", `Returned one resource${idText}.`);
      return res("ok", "Returned data.");
    case "POST":
      if (s === 201) return res("ok", `Created a new resource${idText}.`);
      if (s === 204) return res("ok", "Request accepted. The server returned nothing.");
      return res("warn", `Request accepted${idText}, but the server did not answer 201 Created.`);
    case "PUT":
      return res("ok", s === 204 ? "Resource replaced. The server returned no content." : `Resource${idText} replaced with the body you sent.`);
    case "PATCH":
      return res("ok", s === 204 ? "Resource updated. The server returned no content." : `Resource${idText} updated with only the fields you sent.`);
    case "DELETE":
      return res("ok", "Resource deleted.");
    case "HEAD":
      return res("ok", "Headers only. A HEAD response never has a body.");
    case "OPTIONS": {
      const allow = getHeader(i.headers, "allow") || getHeader(i.headers, "access-control-allow-methods");
      return allow ? res("ok", `Allowed methods: ${allow}.`) : res("warn", "The server did not list the allowed methods.");
    }
    default:
      return res("ok", "Request completed.");
  }
}

function buildAssertions(i) {
  const list = [];
  const add = (name, pass, detail = "") => list.push({ name, pass, detail });
  const ok = i.status != null && i.status >= 200 && i.status < 300;
  const expected = EXPECTED_STATUS[i.method] || [200];
  const ct = String(getHeader(i.headers, "content-type") || "");
  const emptyExpected = i.method === "HEAD" || i.status === 204;

  add("Request reached the server", i.status != null);
  add("Status code is 2xx", ok, `Got ${i.status}`);
  add(`${i.method} returns an expected status`, expected.includes(i.status), `Expected ${expected.join(" / ")}, got ${i.status}`);
  add("No server error (5xx)", !(i.status >= 500));
  add("Not rate limited (429)", i.status !== 429);
  if (i.ms != null) {
    add("Response time under 2000 ms", i.ms < 2000, `${Math.round(i.ms)} ms`);
    add("Response time under 1000 ms", i.ms < 1000, `${Math.round(i.ms)} ms`);
  }
  if (!emptyExpected) {
    add("Content-Type header is present", !!ct);
    if (/json/i.test(ct)) add("Body is valid JSON", i.isJson);
    add("Body is not empty", i.raw.length > 0 || i.pretty.length > 0);
  } else {
    add("Body is empty, as expected", i.raw.length === 0 && i.pretty.length === 0);
  }
  if (i.isJson && !emptyExpected) {
    add("JSON is an object or array", typeof i.parsed === "object" && i.parsed !== null);
  }
  if (i.method === "OPTIONS") {
    add("Allow header lists methods", !!(getHeader(i.headers, "allow") || getHeader(i.headers, "access-control-allow-methods")));
  }
  const idInUrl = /\/(\d+)\/?(\?.*)?$/.exec(i.url || i.path)?.[1];
  const obj = i.parsed && typeof i.parsed === "object" && !Array.isArray(i.parsed) ? i.parsed : null;
  if ((i.method === "PUT" || i.method === "PATCH") && ok && obj && idInUrl && obj.id !== undefined) {
    add(`Response id matches the id in the URL (${idInUrl})`, String(obj.id) === idInUrl, `Got id ${obj.id}`);
  }
  if (i.method === "POST" && ok && obj) add("Response contains the id of the new resource", obj.id !== undefined);
  if (i.method === "GET" && ok && Array.isArray(i.parsed)) add("List has at least one item", i.parsed.length > 0);
  if (i.knownRequest) {
    const sent = !!(i.reqBody && i.reqBody.trim()) || i.reqBodyKind === "form";
    add(
      HAS_BODY[i.method] ? `${i.method} sends a request body` : `${i.method} sends no request body`,
      HAS_BODY[i.method] ? sent : !sent
    );
  }
  return list;
}

function highlight(text) {
  if (text.length > 200000) return text;
  const re = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const out = [];
  let last = 0, m, n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) {
      out.push(<span key={n++} className={m[2] ? "t-k" : "t-s"}>{m[1]}</span>);
      if (m[2]) out.push(m[2]);
    } else {
      const cls = /^(true|false|null)$/.test(m[0]) ? "t-b" : "t-n";
      out.push(<span key={n++} className={cls}>{m[0]}</span>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/* ---------- error sections ---------- */

const VALIDATION_LABEL = {
  missing: "Missing field",
  type: "Type mismatch",
  format: "Invalid format",
  enum: "Invalid value",
  range: "Out of range",
};
const SERVER_LABEL = {
  duplicate: "Duplicate data",
  auth: "Authentication",
  not_found: "Not found",
  validation: "Rejected by server",
  server: "Server error",
  client: "Client error",
};

function ValidationPanel({ errors, blocked }) {
  if (!errors?.length) return null;
  return (
    <div className="rv-issues" role="alert">
      <h5>Validation errors ({errors.length}){blocked ? ": request was not sent" : ""}</h5>
      <ul>
        {errors.map((e, n) => (
          <li key={n}>
            <span className="rv-tag">{VALIDATION_LABEL[e.kind] || e.kind}</span>
            {e.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ServerErrorPanel({ error }) {
  if (!error) return null;
  return (
    <div className="rv-issues server" role="alert">
      <h5>Server error</h5>
      <p>
        <span className="rv-tag">{SERVER_LABEL[error.kind] || error.kind}</span>
        HTTP {error.status}
      </p>
      <p className="mono">{error.message}</p>
    </div>
  );
}

/* ---------- component ---------- */

export default function ResponseViewer({ result, endpoint }) {
  const [tab, setTab] = useState("response");
  const [view, setView] = useState("pretty");
  const [copied, setCopied] = useState("");

  const info = useMemo(() => normalize(result, endpoint), [result, endpoint]);
  const assertions = useMemo(() => (info && !result?.error ? buildAssertions(info) : []), [info, result]);

  if (!result) return null;

  const copy = (key, text) => {
    navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(""), 1500);
  };

  const validationErrors = result.validationErrors || [];

  // validate = "block": the request was not sent, only the validation errors exist
  if (result.validationFailed) {
    return (
      <div className="rv">
        <style>{css}</style>
        <ValidationPanel errors={validationErrors} blocked />
      </div>
    );
  }

  if (result.error) {
    return (
      <div className="rv">
        <style>{css}</style>
        <div className="rv-error" role="alert">
          <strong>Request failed</strong>
          <p>{result.message}</p>
          {result.url && <code>{result.url}</code>}
        </div>
        {result.tokenSkipped && (
          <p className="rv-hint">Token not sent: this address is on a different host than your base URL.</p>
        )}
      </div>
    );
  }

  const passed = assertions.filter((a) => a.pass).length;
  const statusClass = info.ok === true ? "ok" : info.ok === false || info.status >= 400 ? "bad" : "warn";
  const bodyText = view === "pretty" ? info.pretty : info.raw || info.pretty;
  const emptyBody = !info.pretty && !info.raw;
  const outcome = describeOutcome(info);
  const mi = METHOD_INFO[info.method] || METHOD_INFO.GET;
  const yn = (v) => (v ? "Yes" : "No");

  return (
    <div className="rv">
      <style>{css}</style>

      <div className="rv-top">
        <span className={`rv-method m-${info.method.toLowerCase()}`}>{info.method}</span>
        <span className="rv-path">{info.path}</span>
        <span className={`rv-pill ${statusClass}`}>
          {info.status} {info.statusText}
        </span>
      </div>

      {info.tokenSkipped && (
        <p className="rv-hint">Token not sent: this address is on a different host than your base URL.</p>
      )}

      <ValidationPanel errors={validationErrors} />
      <ServerErrorPanel error={result.serverError} />

      <div className="rv-stats">
        <div><span>Response time</span><strong>{info.ms != null ? `${Math.round(info.ms)} ms` : "—"}</strong></div>
        <div><span>Size</span><strong>{formatSize(info.size)}</strong></div>
        <div><span>Assertions</span><strong>{passed}/{assertions.length}</strong></div>
      </div>

      <div className="rv-tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="rv-panel">
        {tab === "response" && (
          <>
            <div className={`rv-insight ${outcome.tone}`}>
              <div className="rv-insight-head">
                <strong>{info.method}: {mi.use}</strong>
                <span className="rv-chips">
                  <span>Body: {yn(mi.body)}</span>
                  <span>Safe: {yn(mi.safe)}</span>
                  <span>Idempotent: {mi.idem}</span>
                </span>
              </div>
              <p>{outcome.text}</p>
              {info.sentEmpty && mi.body && info.reqBodyKind !== "form" && (
                <p className="rv-note">The request body was empty. Add the fields you want to send.</p>
              )}
            </div>
            <div className="rv-panel-head">
              <h5>{info.isJson ? "JSON Response" : "Response"}</h5>
              <button className="rv-toggle" onClick={() => setView(view === "pretty" ? "raw" : "pretty")}>
                {view === "pretty" ? "Pretty" : "Raw"}
              </button>
            </div>
            <div className="rv-code">
              <span className="rv-lang">{info.isJson ? "json" : "text"}</span>
              <button className="rv-copy" onClick={() => copy("body", bodyText)} aria-label="Copy response">
                {copied === "body" ? "Copied" : "Copy"}
              </button>
              <pre>
                {emptyBody
                  ? info.method === "HEAD" || info.status === 204
                    ? "No body. This response only returns headers."
                    : "The response body is empty."
                  : info.isJson && view === "pretty" ? highlight(bodyText) : bodyText}
              </pre>
            </div>
          </>
        )}

        {tab === "request" && (
          <>
            <div className="rv-panel-head"><h5>Request</h5></div>
            <dl className="rv-kv">
              <dt>Method</dt><dd>{info.method}</dd>
              <dt>URL</dt><dd className="mono">{info.url || "—"}</dd>
            </dl>
            <h6>Headers</h6>
            {Object.keys(info.reqHeaders).length ? (
              <dl className="rv-kv rv-rows">
                {Object.entries(info.reqHeaders).map(([k, v]) => (
                  <div className="rv-kv-row" key={k}><dt>{k}</dt><dd className="mono">{maskAuth(v)}</dd></div>
                ))}
              </dl>
            ) : <p className="rv-muted">No request headers were returned by the runner.</p>}
            <h6>Body</h6>
            {info.reqBody ? (
              <div className="rv-code"><pre>{highlight(info.reqBody)}</pre></div>
            ) : <p className="rv-muted">{HAS_BODY[info.method] ? (info.reqBodyKind === "form" ? "Sent as form data. File contents are not shown." : "No body sent.") : `${info.method} does not send a body.`}</p>}
          </>
        )}

        {tab === "headers" && (
          <>
            <div className="rv-panel-head"><h5>Response headers</h5></div>
            {Object.keys(info.headers).length ? (
              <dl className="rv-kv rv-rows">
                {Object.entries(info.headers).map(([k, v]) => (
                  <div className="rv-kv-row" key={k}><dt>{k}</dt><dd className="mono">{String(v)}</dd></div>
                ))}
              </dl>
            ) : <p className="rv-muted">No headers available. The browser hides some headers unless the server allows them (CORS).</p>}
          </>
        )}

        {tab === "assertions" && (
          <>
            <div className="rv-panel-head">
              <h5>Assertions</h5>
              <span className={`rv-pill ${passed === assertions.length ? "ok" : "bad"}`}>{passed}/{assertions.length} passed</span>
            </div>
            <ul className="rv-list">
              {assertions.map((a) => (
                <li key={a.name} className={a.pass ? "pass" : "fail"}>
                  <span aria-label={a.pass ? "Passed" : "Failed"}>{a.pass ? "✓" : "✕"}</span>
                  <div>{a.name}{!a.pass && a.detail && <small>{a.detail}</small>}</div>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === "logs" && (
          <>
            <div className="rv-panel-head"><h5>Logs</h5></div>
            <ul className="rv-logs">
              {(info.logs?.length ? info.logs : [
                `Prepared ${info.method} request`,
                `Sent to ${info.url || info.path}`,
                info.reqBody ? `Request body: ${formatSize(new Blob([info.reqBody]).size)}` : "No request body",
                `Received ${info.status} ${info.statusText}${info.ms != null ? ` in ${Math.round(info.ms)} ms` : ""}`,
                `Response size ${formatSize(info.size)}`,
                info.isJson ? "Parsed response as JSON" : "Response is not JSON",
              ]).map((l, n) => <li key={n}>{l}</li>)}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- styles ---------- */

const css = `
.rv{margin-top:22px;font-family:inherit;color:#111827}
.rv-top{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.rv-method{font-size:12px;font-weight:600;padding:5px 12px;border-radius:999px;background:#d9f5e3;color:#13803f}
.rv-method.m-post{background:#d9f5e3;color:#13803f}
.rv-method.m-put{background:#fdecc8;color:#92580a}
.rv-method.m-patch{background:#e9defc;color:#6234b8}
.rv-method.m-delete{background:#fde0e0;color:#b42318}
.rv-method.m-get{background:#dbeafe;color:#1d4ed8}
.rv-method.m-head,.rv-method.m-options{background:#e5e7eb;color:#374151}
.rv-path{font-weight:600;font-size:17px;flex:1;word-break:break-all}
.rv-pill{font-size:13px;font-weight:600;padding:5px 12px;border-radius:999px}
.rv-pill.ok{background:#d9f5e3;color:#13803f}
.rv-pill.warn{background:#fdecc8;color:#92580a}
.rv-pill.bad{background:#fde0e0;color:#b42318}
.rv-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:18px}
.rv-stats>div{background:#f1f1f1;border-radius:14px;padding:18px 20px;display:flex;flex-direction:column;gap:6px}
.rv-stats span{color:#6b7280;font-size:15px}
.rv-stats strong{font-size:19px}
.rv-tabs{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px}
.rv-tabs button{border:1px solid #e5e7eb;background:#fff;border-radius:999px;padding:11px 20px;font-size:16px;cursor:pointer;color:#111827}
.rv-tabs button.on{background:#111827;color:#fff;border-color:#111827}
.rv-tabs button:focus-visible,.rv-toggle:focus-visible,.rv-copy:focus-visible,.rv-seg button:focus-visible{outline:2px solid #1d4ed8;outline-offset:2px}
.rv-panel{background:#f1f1f1;border-radius:16px;padding:22px}
.rv-panel-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:12px}
.rv-panel h5{margin:0;font-size:19px}
.rv-panel h6{margin:18px 0 8px;font-size:15px}
.rv-toggle{border:0;background:#d9f5e3;color:#13803f;font-weight:600;font-size:13px;padding:5px 14px;border-radius:999px;cursor:pointer}
.rv-code{position:relative;background:#e6e6e6;border-radius:14px;padding:18px 20px}
.rv-lang{position:absolute;top:12px;left:20px;font-size:13px;color:#6b7280}
.rv-copy{position:absolute;top:10px;right:12px;border:0;background:#fff;border-radius:999px;padding:7px 14px;font-size:13px;cursor:pointer}
.rv-code pre{margin:26px 0 0;max-height:440px;overflow:auto;font:15px/1.7 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#0b2a5b}
.t-k{color:#0b3d91}.t-s{color:#a0381c}.t-n{color:#0f766e}.t-b{color:#7c3aed}
.rv-kv{margin:0;display:grid;gap:8px}
.rv-kv{grid-template-columns:200px minmax(0,1fr)}
.rv-rows{grid-template-columns:minmax(0,1fr)}
.rv-kv-row{grid-template-columns:200px minmax(0,1fr)}
.rv-kv-row{display:grid;gap:12px;padding:8px 0;border-bottom:1px solid #e0e0e0}
.rv-kv dt{font-weight:600;color:#374151;word-break:break-word}
.rv-kv dd{margin:0;min-width:0;overflow-wrap:anywhere}
.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px}
.rv-muted{color:#6b7280;font-size:14px;margin:8px 0 0}
.rv-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.rv-list li{display:flex;gap:12px;align-items:flex-start;background:#fff;border-radius:10px;padding:11px 14px}
.rv-list li>span{font-weight:700;width:20px}
.rv-list li.pass>span{color:#13803f}.rv-list li.fail>span{color:#b42318}
.rv-list small{display:block;color:#b42318;margin-top:2px}
.rv-seg{display:flex;gap:6px}
.rv-seg button{border:1px solid #d5dbe3;background:#fff;border-radius:999px;padding:6px 14px;cursor:pointer;font-size:13px}
.rv-seg button.on{background:#111827;color:#fff;border-color:#111827}
.rv-logs{margin:0;padding:0;list-style:none;font:14px/1.9 ui-monospace,Menlo,Consolas,monospace;color:#374151}
.rv-insight{background:#fff;border-radius:14px;border-left:4px solid #13803f;padding:14px 18px;margin-bottom:16px}
.rv-insight.warn{border-left-color:#d97706}
.rv-insight.bad{border-left-color:#b42318}
.rv-insight-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.rv-chips{display:flex;gap:6px;flex-wrap:wrap}
.rv-chips span{background:#f1f1f1;border-radius:999px;padding:3px 10px;font-size:12px;color:#374151}
.rv-insight p{margin:8px 0 0}
.rv-insight .rv-note{color:#92580a;font-size:14px}
.rv-error{background:#fde0e0;color:#7f1d1d;border-radius:14px;padding:16px 20px}
.rv-error p{margin:6px 0}
.rv-hint{background:#fdecc8;color:#7a4a08;border-radius:10px;padding:10px 14px;margin:0 0 14px;font-size:14px}
.rv-issues{background:#fff;border-radius:14px;border-left:4px solid #d97706;padding:14px 18px;margin-bottom:16px}
.rv-issues.server{border-left-color:#b42318}
.rv-issues h5{margin:0 0 8px;font-size:16px}
.rv-issues ul{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.rv-issues p{margin:4px 0}
.rv-tag{display:inline-block;background:#fdecc8;color:#92580a;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;margin-right:8px}
.rv-issues.server .rv-tag{background:#fde0e0;color:#b42318}
@media (max-width:640px){.rv-stats{grid-template-columns:1fr}.rv-kv-row,.rv-kv{grid-template-columns:1fr}}
`;