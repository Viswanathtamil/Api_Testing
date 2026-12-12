import { Fragment, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSpec } from "../context/SpecContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { getModules } from "../utils/parseSpec.js";
import { CATEGORY_LABEL, checkEndpoint, classify } from "../utils/bulkRunner.js";
import MethodBadge from "../components/MethodBadge.jsx";
import ResponseViewer from "../components/ResponseViewer.jsx";
import AppHeader from "../components/AppHeader.jsx";
import PageToolbar from "../components/PageToolbar.jsx";
import Spinner from "../components/Spinner.jsx";
import { validateUrl } from "../utils/validateUrl.js";
import { downloadReport, FORMATS } from "../utils/downloadReport.js";

const ALL = "__all__";
const SAFE = ["GET", "HEAD", "OPTIONS"];
const CHANGING = ["POST", "PUT", "PATCH", "DELETE"];
const ALL_METHODS = [...SAFE, ...CHANGING];
const CONCURRENCY = 4;

const SCOPES = [
  { key: "all", label: "All" },
  { key: "method", label: "By method" },
  { key: "single", label: "Single endpoint" },
];

export default function StatusPage() {
  const { name } = useParams();
  const scope = decodeURIComponent(name);
  const { spec, fileName, baseUrl, token } = useSpec();
  const { tokens } = useAuth(); // per-domain auth + CSRF (was missing: bulk runs sent none of it)

  const [methods, setMethods] = useState(ALL_METHODS);
  const [typedUrl, setTypedUrl] = useState(null); // null = dashboard Base URL
  const [runScope, setRunScope] = useState("all"); // all | method | single
  const [oneMethod, setOneMethod] = useState("GET"); // By method mode
  const [pickedId, setPickedId] = useState(""); // Single endpoint mode
  const [rows, setRows] = useState([]);
  const [running, setRunning] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [downloadFormat, setDownloadFormat] = useState("csv");
  const stopRef = useRef(false);

  const modules = useMemo(() => getModules(spec), [spec]);
  const endpoints = useMemo(() => {
    const list = scope === ALL ? Object.values(modules).flat() : modules[scope] || [];
    const seen = new Set();
    return list.filter((e) => !seen.has(e.id) && seen.add(e.id));
  }, [modules, scope]);

  const url = typedUrl ?? baseUrl ?? "";

  // Base URL suggestions: dashboard value + hosts found in the file
  const urlOptions = useMemo(() => {
    const hosts = endpoints.map((e) => e.path.match(/^https?:\/\/[^/]+/i)?.[0]);
    return [...new Set([baseUrl, ...hosts].filter(Boolean))];
  }, [endpoints, baseUrl]);

  // File la full URL iruntha, pudhu Base URL ku maathi run pannum
  const withUrl = (endpoint) => {
    const from = (baseUrl || "").replace(/\/$/, "");
    const to = url.replace(/\/$/, "");
    if (!from || from === to || !endpoint.path.startsWith(from + "/")) return endpoint;
    return { ...endpoint, path: to + endpoint.path.slice(from.length) };
  };

  const toggle = (m) =>
    setMethods((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));

  const changeScope = (key) => {
    if (running) return;
    setRunScope(key);
    setRows([]);
    setOpenId(null);
  };

  const selected = useMemo(() => {
    if (runScope === "method") return endpoints.filter((e) => e.method === oneMethod);
    if (runScope === "single") return endpoints.filter((e) => e.id === pickedId);
    return endpoints.filter((e) => methods.includes(e.method));
  }, [endpoints, runScope, oneMethod, pickedId, methods]);

  const changingCount = selected.filter((e) => CHANGING.includes(e.method)).length;

  const buttonLabel =
    runScope === "single"
      ? "Check this endpoint"
      : runScope === "method"
      ? `Run ${oneMethod} (${selected.length} APIs)`
      : `Check ${selected.length} APIs`;

  // Validate the Base URL only when a selected endpoint actually uses it
  // (endpoints with their own absolute https:// URL do not need it).
  const needsBase = selected.some((e) => !/^https?:\/\//i.test(e.path));
  const urlCheck = needsBase
    ? validateUrl(url)
    : { valid: true, warning: false, message: "" };

  const start = async () => {
    if (!urlCheck.valid) return; // never run with an invalid URL
    if (
      changingCount &&
      !window.confirm(`${changingCount} APIs can change or delete data. Run them?`)
    )
      return;
    stopRef.current = false;
    setRunning(true);
    setOpenId(null);
    const list = selected.map(withUrl);
    setRows(list.map((endpoint) => ({ endpoint, state: "pending", result: null })));
    // Private copy of the per-domain credentials. requestRunner writes the newest CSRF
    // values into it after every response, so the NEXT request uses them.
    const live = JSON.parse(JSON.stringify(tokens || {}));
    const csrfOn = Object.values(live).some((v) => v && typeof v === "object" && v.csrfEnabled);
    let next = 0;
    const patch = (i, p) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...p } : r)));

    const worker = async () => {
      while (!stopRef.current) {
        const i = next++;
        if (i >= list.length) return;
        patch(i, { state: "running" });
        const result = await checkEndpoint({
          spec,
          endpoint: list[i],
          baseUrl: url,
          token,
          tokens: live,
          live: true,
        });
        patch(i, { state: "done", result });
      }
    };
    // CSRF on: one request at a time (the token changes after every response)
    const workers = Math.min(csrfOn ? 1 : CONCURRENCY, list.length);
    await Promise.all(Array.from({ length: workers }, worker));
    setRunning(false);
  };

  const counts = rows.reduce((acc, r) => {
    const c = r.state === "done" ? classify(r.result) : "pending";
    acc[c] = (acc[c] || 0) + 1;
    return acc;
  }, {});
  const done = rows.filter((r) => r.state === "done").length;

  const exportReport = async () => {
    // Keep the existing execution results unchanged; only map them to export columns.
    const exportRows = rows.map((r) => ({
      method: r.endpoint.method,
      path: r.endpoint.path,
      status: r.result?.status ?? (r.state === "done" ? "" : r.state),
      time: r.result?.time ?? "",
      result: r.state === "done" ? CATEGORY_LABEL[classify(r.result)] : r.state,
    }));

    try {
      await downloadReport(downloadFormat, exportRows);
    } catch (error) {
      console.error("API report download failed:", error);
      window.alert(
        `Unable to download ${downloadFormat.toUpperCase()} report. Please check that the required package is installed.
${error?.message || error}`
      );
    }
  };

  return (
    <div className="module-page">
      <AppHeader>
        <Link className="toplink" to="/dashboard">
          Dashboard
        </Link>
      </AppHeader>

      <main className="container">
        <PageToolbar
          backTo={scope === ALL ? "/dashboard" : `/module/${encodeURIComponent(scope)}`}
          onRefresh={selected.length ? start : undefined}
          refreshing={running}
        />
        <h1>Status check</h1>
        <p className="muted small">
          {fileName} · {scope === ALL ? "all modules" : scope} · {endpoints.length} endpoints
        </p>

        {/* Authorization dashboard la mattum; inga Base URL */}
        <div className="method-pick">
          <strong>Base URL:</strong>
          <input
            list="base-urls"
            value={url}
            onChange={(e) => setTypedUrl(e.target.value)}
            placeholder="Type or select base URL"
            disabled={running}
            style={{ width: "100%", maxWidth: 420, padding: "8px 10px" }}
          />
          <datalist id="base-urls">
            {urlOptions.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>

        {/* Run scope: All / By method / Single endpoint */}
        <div className="method-pick">
          <strong>Run scope:</strong>
          {SCOPES.map((s) => (
            <label key={s.key} className="check">
              <input
                type="radio"
                name="runScope"
                checked={runScope === s.key}
                onChange={() => changeScope(s.key)}
                disabled={running}
              />
              {s.label}
            </label>
          ))}
        </div>

        {runScope === "all" && (
          <div className="method-pick">
            <strong>Methods to test:</strong>
            {ALL_METHODS.map((m) => (
              <label key={m} className="check">
                <input type="checkbox" checked={methods.includes(m)} onChange={() => toggle(m)} />
                {m}
              </label>
            ))}
          </div>
        )}

        {runScope === "method" && (
          <div className="method-pick">
            <strong>Method:</strong>
            {ALL_METHODS.map((m) => (
              <label key={m} className="check">
                <input
                  type="radio"
                  name="oneMethod"
                  checked={oneMethod === m}
                  onChange={() => setOneMethod(m)}
                />
                {m}
              </label>
            ))}
          </div>
        )}

        {runScope === "single" && (
          <div className="method-pick">
            <strong>Endpoint:</strong>
            <select
              value={pickedId}
              onChange={(e) => setPickedId(e.target.value)}
              style={{ width: "100%", maxWidth: 420, padding: "8px 10px" }}
            >
              <option value="">Select an endpoint…</option>
              {endpoints.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.method} {e.path}
                </option>
              ))}
            </select>
          </div>
        )}

        {changingCount > 0 && (
          <div className="warn">
            POST, PUT, PATCH and DELETE send sample data and can create, change or delete real
            records. Only enable them on a test server.
          </div>
        )}

        {urlCheck.message && <div className="warn">{urlCheck.message}</div>}

        <div className="actions">
          <button
            className="btn primary"
            onClick={start}
            disabled={running || !selected.length || !urlCheck.valid}
            style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
          >
            {running ? (
              <>
                <Spinner size={16} tone="light" label="" /> Checking… {done}/{rows.length}
              </>
            ) : (
              buttonLabel
            )}
          </button>
          {running && (
            <button className="btn" onClick={() => (stopRef.current = true)}>
              Stop
            </button>
          )}
          {!running && rows.length > 0 && (
            <>
              <select
                className="btn"
                aria-label="Choose report format"
                value={downloadFormat}
                onChange={(e) => setDownloadFormat(e.target.value)}
              >
                {FORMATS.map((format) => (
                  <option key={format.id} value={format.id}>
                    {format.label}
                  </option>
                ))}
              </select>
              <button className="btn" onClick={exportReport}>
                Download Report
              </button>
            </>
          )}
        </div>

        {rows.length > 0 && (
          <>
            <div className="summary">
              {["ok", "auth", "client", "server", "slow", "failed", "skipped"]
                .filter((c) => c !== "slow" || counts.slow)
                .map((c) => (
                <div key={c} className={`sum sum-${c}`}>
                  <b>{counts[c] || 0}</b>
                  <span>{CATEGORY_LABEL[c]}</span>
                </div>
              ))}
            </div>

            <table className="status-table">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Path</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const cat = r.state === "done" ? classify(r.result) : "pending";
                  const isOpen = openId === r.endpoint.id;
                  return (
                    <Fragment key={r.endpoint.id}>
                      <tr
                        className="srow"
                        onClick={() => r.state === "done" && setOpenId(isOpen ? null : r.endpoint.id)}
                      >
                        <td>
                          <MethodBadge method={r.endpoint.method} />
                        </td>
                        <td className="mono">{r.endpoint.path}</td>
                        <td>{r.result?.status ?? (r.state === "running" ? "…" : "–")}</td>
                        <td>{r.result?.time != null ? `${r.result.time} ms` : "–"}</td>
                        <td>
                          <span className={`pill pill-${cat}`}>
                            {r.state === "running" ? (
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <Spinner size={12} label="" /> Running
                              </span>
                            ) : (
                              CATEGORY_LABEL[cat]
                            )}
                          </span>
                          {r.result?.partial === "toolarge" && (
                            <div className="muted small">large response</div>
                          )}
                          {r.result?.tokenSkipped && (
                            <div className="muted small">token not sent (other host)</div>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={5}>
                            {r.result?.skipped ? (
                              <p className="muted">{r.result.message}</p>
                            ) : (
                              <>
                                {r.result?.notice && <div className="warn info">{r.result.notice}</div>}
                                <ResponseViewer result={r.result} endpoint={r.endpoint} />
                              </>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small">
              Click a finished row to see its response. "Needs token" means the server answered
              with 401/403, so the API is reachable but requires login.
            </p>
          </>
        )}
      </main>
    </div>
  );
}