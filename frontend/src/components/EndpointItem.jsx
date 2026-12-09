import { useMemo, useState } from "react";
import MethodBadge from "./MethodBadge.jsx";
import ParamTable from "./ParamTable.jsx";
import ResponseViewer from "./ResponseViewer.jsx";
import { useSpec } from "../context/SpecContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import {
  getParameters,
  getRequestBody,
  paramDefault
} from "../utils/parseSpec.js";
import { runRequest } from "../utils/requestRunner.js";
import { validateUrl } from "../utils/validateUrl.js";

const BODY_METHODS = ["POST", "PUT", "PATCH"];

function formatSize(bytes) {
  return bytes > 1048576
    ? (bytes / 1048576).toFixed(1) + " MB"
    : Math.ceil(bytes / 1024) + " KB";
}

export default function EndpointItem({ endpoint }) {
  const { spec, baseUrl, token } = useSpec();
  const { tokens } = useAuth(); // per-domain auth + CSRF (was missing: single runs sent none of it)
  const method = endpoint.method.toUpperCase();
  const [open, setOpen] = useState(false);

  const params = useMemo(() => {
    const fromSpec = getParameters(spec, endpoint);
    const names = [...endpoint.path.matchAll(/\{(\w+)\}/g)].map(
      (m) => m[1]
    );

    const missing = names
      .filter(
        (n) => !fromSpec.some(
          (p) => p.in === "path" && p.name === n
        )
      )
      .map((n) => ({
        name: n,
        in: "path",
        required: true,
        description: "",
        schema: { type: "string" }
      }));

    return [...missing, ...fromSpec];
  }, [spec, endpoint]);

  const body = useMemo(() => {
    const fromSpec = getRequestBody(spec, endpoint);

    if (fromSpec) return fromSpec;

    if (BODY_METHODS.includes(method)) {
      return {
        kind: "json",
        contentType: "application/json",
        sample: {}
      };
    }

    return null;
  }, [spec, endpoint, method]);

  const initialValues = () => {
    const o = {};

    params.forEach((p) => {
      const d = paramDefault(p);
      if (d !== "") o[`${p.in}:${p.name}`] = d;
    });

    return o;
  };

  const [values, setValues] = useState(initialValues);
  const [formValues, setFormValues] = useState({});
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [urlWarning, setUrlWarning] = useState(""); // http:// security warning

  const [bodyText, setBodyText] = useState(() =>
    body?.kind === "json"
      ? JSON.stringify(body.sample ?? {}, null, 2)
      : ""
  );

  const setValue = (key, v) =>
    setValues((prev) => ({ ...prev, [key]: v }));

  const setForm = (key, v) =>
    setFormValues((prev) => ({ ...prev, [key]: v }));

  const fail = (message) =>
    setResult({ error: true, message, url: "" });

  const execute = async () => {
    setResult(null);
    setUrlWarning("");

    // 1. Validate the URL before anything is sent.
    //    If the endpoint has its own absolute URL, check that one; otherwise check the Base URL.
    const urlToCheck = /^https?:\/\//i.test(endpoint.path)
      ? endpoint.path.replace(/\{[^}]+\}/g, "x") // placeholders like {id} are not part of the host check
      : baseUrl;

    const check = validateUrl(urlToCheck);

    if (!check.valid) {
      return fail(check.message);
    }
    if (check.warning) {
      setUrlWarning(check.message); // allowed, but warn the user
    }

    const missingPath = params.filter(
      (p) =>
        p.in === "path" &&
        !String(values[`path:${p.name}`] ?? "").trim()
    );

    if (missingPath.length) {
      return fail(
        "Enter a value for: " +
        missingPath.map((p) => p.name).join(", ")
      );
    }

    if (body?.kind === "json" && bodyText.trim()) {
      try {
        JSON.parse(bodyText);
      } catch (e) {
        return fail("Request body is not valid JSON: " + e.message);
      }
    }

    if (body?.kind === "form") {
      const miss = body.fields.filter(
        (f) =>
          f.required &&
          (!formValues[f.name] || formValues[f.name].length === 0)
      );

      if (miss.length) {
        return fail(
          "Required field missing: " +
          miss.map((f) => f.name).join(", ")
        );
      }
    }

    setLoading(true);

    try {
      const res = await runRequest({
        baseUrl,
        endpoint,
        params,
        values,
        token,
        tokens,
        bodyKind: body?.kind,
        bodyText,
        formValues,
        contentType: body?.contentType
      });

      const updatedResult = {
        ...res,
        method,
        request: {
          method,
          url: res.url,
          // the headers that were REALLY sent (auth, CSRF header, Cookie ...)
          headers: res.sentHeaders ?? {},
          body:
            body?.kind === "json" && bodyText.trim()
              ? bodyText
              : undefined,
          bodyKind: body?.kind
        }
      };

      setResult(updatedResult);

      // SHOW ONLY HTTP STATUS CODE IN POPUP
      if (
        !res.error &&
        Number.isFinite(Number(res.status))
      ) {
        const statusCode = res.status;
        const statusText = res.statusText || "";

        window.alert(
          `${statusCode}${statusText ? " " + statusText : ""}`
        );
      }

    } catch (e) {
      fail(e.message);
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setValues(initialValues());
    setFormValues({});
    setResetKey((k) => k + 1);
    setResult(null);
    setUrlWarning("");

    if (body?.kind === "json") {
      setBodyText(JSON.stringify(body.sample ?? {}, null, 2));
    }
  };

  return (
    <div className={`endpoint ep-${method.toLowerCase()} ${open ? "open" : ""}`}>

      {/* FIX: was className="ep-head", which clashed with the wrapper's ep-head (HEAD method) class */}
      <button
        className="ep-header"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <MethodBadge method={endpoint.method} />
        <span className="ep-path">{endpoint.path}</span>
        <span className="ep-summary">
          {endpoint.op.summary || ""}
        </span>
        <span className="chev">{open ? "˄" : "˅"}</span>
      </button>

      {open && (
        <div className="ep-body">

          {endpoint.op.description && (
            <p className="muted">{endpoint.op.description}</p>
          )}

          <h4>Parameters</h4>

          <ParamTable
            params={params}
            values={values}
            onChange={setValue}
          />

          {body?.kind === "json" && (
            <>
              <h4>
                Request body{" "}
                <span className="muted small">
                  {body.contentType}
                </span>
              </h4>

              <textarea
                className="body-editor"
                spellCheck={false}
                rows={10}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
              />
            </>
          )}

          {body?.kind === "form" && (
            <>
              <h4>
                Request body{" "}
                <span className="muted small">
                  {body.contentType}
                </span>
              </h4>

              <table className="param-table">
                <tbody>
                  {body.fields.map((f) => {
                    const sel = formValues[f.name];
                    const files = Array.isArray(sel)
                      ? sel
                      : sel
                        ? [sel]
                        : [];

                    return (
                      <tr key={f.name}>
                        <td>
                          <div className="param-name">
                            {f.name}
                            {f.required && (
                              <span className="req"> *</span>
                            )}
                          </div>

                          <div className="muted small">
                            {f.isFile
                              ? f.isArray
                                ? "files (multiple)"
                                : "file"
                              : "text"}
                          </div>

                          {f.description && (
                            <div className="muted small">
                              {f.description}
                            </div>
                          )}
                        </td>

                        <td>
                          {f.isFile ? (
                            <>
                              <input
                                key={resetKey}
                                type="file"
                                multiple={f.isArray}
                                onChange={(e) => {
                                  const list = Array.from(
                                    e.target.files
                                  );

                                  setForm(
                                    f.name,
                                    f.isArray ? list : list[0]
                                  );
                                }}
                              />

                              {files.map((file) => (
                                <div
                                  className="muted small"
                                  key={file.name}
                                >
                                  {file.name} · {formatSize(file.size)}
                                </div>
                              ))}
                            </>
                          ) : (
                            <input
                              type="text"
                              value={formValues[f.name] ?? ""}
                              placeholder={
                                f.required ? "required" : "optional"
                              }
                              onChange={(e) =>
                                setForm(f.name, e.target.value)
                              }
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}

          {method === "DELETE" && (
            <p className="muted small">
              Delete removes data on the server. Check the id before you run it.
            </p>
          )}

          {urlWarning && <div className="warn">{urlWarning}</div>}

          <div className="actions">
            <button
              className="btn primary"
              onClick={execute}
              disabled={loading}
            >
              {loading ? "Sending…" : "Execute"}
            </button>

            <button
              className="btn"
              onClick={clear}
              disabled={loading}
            >
              Clear
            </button>
          </div>

          <ResponseViewer
            result={result}
            endpoint={endpoint}
          />

        </div>
      )}
    </div>
  );
}