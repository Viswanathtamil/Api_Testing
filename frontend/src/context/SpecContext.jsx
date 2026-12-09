import { createContext, useContext, useEffect, useState } from "react";
import { getConnection } from "../utils/parseSpec.js";

const SpecContext = createContext(null);
const KEY = "api-test-state";
const BASE_KEY = "api-test-base:"; // base URL remembered per file name (not secret)

function load() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function SpecProvider({ children }) {
  const saved = load();
  const [spec, setSpec] = useState(saved.spec || null);
  const [fileName, setFileName] = useState(saved.fileName || "");
  const [baseUrl, setBaseUrlState] = useState(saved.baseUrl || "");
  const [baseSource, setBaseSource] = useState(saved.baseSource || ""); // file | saved | manual
  // SECURITY: the token lives in memory only. It is never written to any storage.
  const [token, setTokenState] = useState("");
  const [tokenSource, setTokenSource] = useState(""); // file | manual

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ spec, fileName, baseUrl, baseSource }));
    } catch {
      /* storage full or blocked – ignore */
    }
  }, [spec, fileName, baseUrl, baseSource]);

  const loadSpec = (parsed, name) => {
    const conn = getConnection(parsed);
    // Drop the token from the spec object so it is never persisted with the spec.
    const { "x-api-test": _meta, ...clean } = parsed;

    let base = conn.baseUrl;
    let src = base ? "file" : "";
    if (!base) {
      try {
        const remembered = localStorage.getItem(BASE_KEY + name);
        if (remembered) {
          base = remembered;
          src = "saved";
        }
      } catch {
        /* ignore */
      }
    }
    setSpec(clean);
    setFileName(name);
    setBaseUrlState(base);
    setBaseSource(src);
    setTokenState(conn.token);
    setTokenSource(conn.token ? "file" : "");
  };

  const setBaseUrl = (v) => {
    setBaseUrlState(v);
    setBaseSource(v ? "manual" : "");
    try {
      if (fileName) localStorage.setItem(BASE_KEY + fileName, v);
    } catch {
      /* ignore */
    }
  };

  const setToken = (v) => {
    setTokenState(v);
    setTokenSource(v ? "manual" : "");
  };

  const reset = () => {
    setSpec(null);
    setFileName("");
    setBaseUrlState("");
    setBaseSource("");
    setTokenState("");
    setTokenSource("");
  };

  return (
    <SpecContext.Provider
      value={{
        spec, fileName, loadSpec, reset,
        baseUrl, setBaseUrl, baseSource,
        token, setToken, tokenSource,
      }}
    >
      {children}
    </SpecContext.Provider>
  );
}

export const useSpec = () => useContext(SpecContext);
