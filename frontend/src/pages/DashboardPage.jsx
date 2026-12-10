import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppHeader from "../components/AppHeader.jsx";
import AppFooter from "../components/AppFooter.jsx";
import ConnectionSettings from "../components/ConnectionSettings.jsx";
import Icon from "../components/Icon.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useSpec } from "../context/SpecContext.jsx";
import {
  getConnection,
  getModules,
  getServers,
  originOf,
  parseSpecText,
} from "../utils/parseSpec.js";
import { hasCredentials } from "../utils/token.js";
import { readfileText } from "../utils/readfile.js";

const FORMATS = [
  { title: "Swagger / OpenAPI", text: "The swagger.json from your backend." },
  { title: "Postman collection", text: "A collection exported as JSON." },
  { title: "Text list", text: "One API per line. Notepad works." },
];

// A stored credential counts only when it really has a value
// (old format = plain string, new format = auth object with a type).
const isFilled = (v) => (typeof v === "string" ? !!v.trim() : hasCredentials(v));

export default function DashboardPage() {
  // clearTokens is optional: used only if your AuthContext provides it.
  const { user, tokens, seedTokens, clearTokens } = useAuth();
  // NOTE: setBaseUrl must be exposed by SpecContext (see ConnectionSettings)
  const { spec, fileName, baseUrl, token, setBaseUrl, loadSpec, reset } = useSpec();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState("");

  const modules = useMemo(() => (spec ? getModules(spec) : {}), [spec]);
  const servers = useMemo(() => (spec ? getServers(spec) : []), [spec]);
  const names = Object.keys(modules);
  const stats = useMemo(() => {
    const all = [...new Map(Object.values(modules).flat().map((e) => [e.id, e])).values()];
    const byMethod = all.reduce((a, e) => ((a[e.method] = (a[e.method] || 0) + 1), a), {});
    return { total: all.length, byMethod };
  }, [modules]);

  // Base URL is mandatory (and must be a full address). The token is optional.
  const validBase = /^https?:\/\/\S+$/i.test(baseUrl.trim());
  const needsBase = !!spec && !validBase;
  const step1Done = !!spec && validBase;

  // "Found" only when the file gave a token, or the SELECTED domain really has credentials.
  // (An empty entry created by touching the dropdown no longer counts.)
  const hasToken = !!token || isFilled(tokens?.[originOf(baseUrl)]);

  const handleFile = async (file) => {
    setError("");
    if (!file) return;
    try {
      const parsed = parseSpecText(await readfileText(file), file.name);
      // read domain tokens BEFORE loadSpec (it removes the x-api-test block)
      const conn = getConnection(parsed);
      const found = { ...conn.tokens };
      if (conn.token && conn.baseUrl) found[originOf(conn.baseUrl)] ||= conn.token;
      seedTokens(found);
      loadSpec(parsed, file.name);
      setSelected("");
    } catch (e) {
      setError(e.message);
    }
  };

  const removeFile = () => {
    reset();
    clearTokens?.(); // forget credentials typed for the old file (if AuthContext supports it)
    setSelected("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  };

  // Choosing an API switches the Base URL to that API's own domain.
  const onSelectApi = (name) => {
    setSelected(name);
    const first = modules[name]?.[0];
    const origin = first ? originOf(first.path) : "";
    const server = servers.find((s) => s.id === origin);
    if (server && setBaseUrl) setBaseUrl(server.baseUrl);
  };

  const submit = () => {
    if (selected && !needsBase) navigate(`/module/${encodeURIComponent(selected)}`);
  };

  const stepClass = (done, enabled) => `step ${done ? "done" : ""} ${enabled ? "" : "disabled"}`;
  const marker = (n, done) => (
    <div className="step-no">{done ? <Icon name="check" size={16} /> : n}</div>
  );

  return (
    <div className="app-shell">
      <AppHeader />

      <section className="hero-band">
        <div className="band-inner">
          <h1>Welcome back, {user}</h1>
          <p>Upload your API collection, choose a module and start testing in three steps.</p>
        </div>
      </section>

      <main className="dash-grid">
        <div className="panel">
          <ol className="steps">
            {/* Step 1 */}
            <li className={stepClass(step1Done, true)}>
              {marker(1, step1Done)}
              <div className="step-body">
                <h3>Upload your file</h3>
                <p className="muted small">
                  Any file type is accepted, as long as it lists your APIs.
                </p>

                <input
                  ref={inputRef}
                  type="file"
                  hidden
                  onChange={(e) => handleFile(e.target.files[0])}
                />

                {!spec ? (
                  <div
                    className={`dropzone ${dragging ? "drag" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      handleFile(e.dataTransfer.files[0]);
                    }}
                  >
                    <span className="drop-icon">
                      <Icon name="upload" size={26} />
                    </span>
                    <button className="btn primary" onClick={() => inputRef.current?.click()}>
                      Choose file
                    </button>
                    <span className="muted small">or drop it here</span>
                  </div>
                ) : (
                  <>
                    <div className="file-row">
                      <span className="file-icon">
                        <Icon name="file" size={22} />
                      </span>
                      <div className="file-meta">
                        <strong>{fileName}</strong>
                        <span className="muted small">Loaded successfully</span>
                      </div>
                      <button className="btn danger" onClick={removeFile}>
                        Remove
                      </button>
                    </div>

                    <div className="tiles">
                      <div className="tile">
                        <b>{names.length}</b>
                        <span>Modules</span>
                      </div>
                      <div className="tile">
                        <b>{stats.total}</b>
                        <span>Endpoints</span>
                      </div>
                      <div className={`tile ${validBase ? "tile-ok" : "tile-warn"}`}>
                        <b>{validBase ? servers.length || "Set" : "Missing"}</b>
                        <span>{servers.length > 1 ? "Base URLs" : "Base URL"}</span>
                      </div>
                      <div className={`tile ${hasToken ? "tile-ok" : ""}`}>
                        <b>{hasToken ? "Found" : "None"}</b>
                        <span>Auth token</span>
                      </div>
                    </div>

                    <div className="method-chips">
                      {Object.entries(stats.byMethod).map(([m, n]) => (
                        <span key={m} className={`badge badge-${m.toLowerCase()} mini`}>
                          {m} {n}
                        </span>
                      ))}
                    </div>

                    <ConnectionSettings />
                    {needsBase && (
                      <div className="warn">
                        The base URL is required. Select it above to continue. You only do this once
                        per file.
                      </div>
                    )}
                  </>
                )}
                {error && <div className="resp-error">{error}</div>}
              </div>
            </li>

            {/* Step 2 */}
            <li className={stepClass(!!selected, step1Done)}>
              {marker(2, !!selected)}
              <div className="step-body">
                <h3>Select API</h3>
                <label htmlFor="API" className="sr-only">
                  select API
                </label>
                <select
                  id="API"
                  value={selected}
                  disabled={!step1Done}
                  onChange={(e) => onSelectApi(e.target.value)}
                >
                  <option value="">
                    {step1Done ? "Select an API…" : "Complete step 1 first"}
                  </option>
                  {names.map((n) => (
                    <option key={n} value={n}>
                      {n} ({modules[n].length} APIs)
                    </option>
                  ))}
                </select>
              </div>
            </li>

            {/* Step 3 */}
            <li className={stepClass(false, !!selected)}>
              {marker(3, false)}
              <div className="step-body">
                <h3>Submit</h3>
                <div className="actions">
                  <button className="btn primary" disabled={!selected || needsBase} onClick={submit}>
                    Submit
                  </button>
                  <button
                    className="btn"
                    disabled={!step1Done}
                    onClick={() => navigate("/status/__all__")}
                  >
                    Check status of all APIs
                  </button>
                </div>
              </div>
            </li>
          </ol>
        </div>

        <aside className="side">
          <div className="side-card">
            <h4>Supported files</h4>
            <ul className="side-list">
              {FORMATS.map((f) => (
                <li key={f.title}>
                  <strong>{f.title}</strong>
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="side-card">
            <h4>Good to know</h4>
            <ul className="side-list">
              <li>
                <strong>Base URL is required</strong>
                <span>Taken from your file. With many domains, pick one from the dropdown.</span>
              </li>
              <li>
                <strong>Auth token is optional</strong>
                <span>Each domain has its own token. Picked up from your file or pasted by you.</span>
              </li>
              <li>
                <strong>Safe by default</strong>
                <span>Bulk checks run GET requests only unless you choose more.</span>
              </li>
            </ul>
          </div>
        </aside>
      </main>

      <AppFooter />
    </div>
  );
}