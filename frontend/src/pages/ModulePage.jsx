import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSpec } from "../context/SpecContext.jsx";
import { getModules, originOf } from "../utils/parseSpec.js";
import EndpointItem from "../components/EndpointItem.jsx";
import AppHeader from "../components/AppHeader.jsx";
import ConnectionSettings from "../components/ConnectionSettings.jsx";
import PageToolbar from "../components/PageToolbar.jsx";

const METHOD_FILTERS = ["ALL", "GET", "POST", "PUT", "PATCH", "DELETE"];

export default function ModulePage() {
  const { name } = useParams();
  const moduleName = decodeURIComponent(name);
  const navigate = useNavigate();
  const { spec, fileName, baseUrl } = useSpec();
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Refresh: reset filters and clear every endpoint's inputs and results
  const refresh = () => {
    setRefreshing(true);
    setFilter("ALL");
    setSearch("");
    setReloadKey((k) => k + 1);
    setTimeout(() => setRefreshing(false), 400);
  };

  const modules = useMemo(() => getModules(spec), [spec]);
  const endpoints = modules[moduleName] || [];

  // When the Base URL is changed (dropdown above), show the paths of that Base URL below:
  // jump to the module whose endpoints belong to the chosen domain.
  // Only reacts to a CHANGE of the Base URL, so choosing a module by hand still works.
  const prevBase = useRef(baseUrl);
  useEffect(() => {
    if (prevBase.current === baseUrl) return;
    prevBase.current = baseUrl;
    const origin = originOf(baseUrl);
    if (!origin) return;
    const belongs = (e) => originOf(e.path) === origin;
    // already on a module that has this domain: stay (a click on an API sets the Base URL itself)
    if ((modules[moduleName] || []).some(belongs)) return;
    let best = "";
    let bestCount = 0;
    for (const [modName, list] of Object.entries(modules)) {
      const count = list.filter(belongs).length;
      if (count > bestCount) {
        best = modName;
        bestCount = count;
      }
    }
    if (best && best !== moduleName) navigate(`/module/${encodeURIComponent(best)}`);
  }, [baseUrl, modules, moduleName, navigate]);
  const visible = endpoints.filter(
    (e) =>
      (filter === "ALL" || e.method === filter) &&
      e.path.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="module-page">
      <AppHeader>
        <label htmlFor="mod-switch">Select a module</label>
        <select
          id="mod-switch"
          value={moduleName}
          onChange={(e) => navigate(`/module/${encodeURIComponent(e.target.value)}`)}
        >
          {Object.keys(modules).map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </AppHeader>

      <main className="container">
        <PageToolbar backTo="/dashboard" onRefresh={refresh} refreshing={refreshing} />
        <h1>{spec.info?.title || "API"}</h1>
        <p className="muted small">
          {fileName} · version {spec.info?.version || "n/a"}
        </p>

        <ConnectionSettings />

        <div className="module-head">
          <h2 className="module-title">{moduleName}</h2>
          <Link className="btn primary" to={`/status/${encodeURIComponent(moduleName)}`}>
            Check status of all
          </Link>
        </div>

        <div className="filters">
          {METHOD_FILTERS.map((m) => (
            <button
              key={m}
              className={`chip ${filter === m ? "active" : ""}`}
              onClick={() => setFilter(m)}
            >
              {m}
            </button>
          ))}
          <input
            className="search"
            placeholder="Filter by path…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {visible.length === 0 ? (
          <p className="muted">No endpoints match. Try a different filter.</p>
        ) : (
          visible.map((ep) => <EndpointItem key={`${reloadKey}-${ep.id}`} endpoint={ep} />)
        )}
      </main>
    </div>
  );
}