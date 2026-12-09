import { createContext, useContext, useEffect, useState } from "react";
import { loginRequest } from "../utils/auth.js";
import { hasCredentials, hasCsrf, setCsrfRefreshHandler } from "../utils/token.js";

const AuthContext = createContext(null);
const KEY = "api-test-user";
// {
//   "https://api.one.com": <string token OR auth object {
//     type, token, username, password, headerName, ...,
//     csrfEnabled, csrfToken, csrfCookieName, csrfCookieValue, csrfHeaderName
//   }>
// }
const TKEY = "api-test-domain-tokens";

// A stored credential counts only when it really has a value
// (an auth credential OR a CSRF token/cookie the user typed).
const isFilled = (v) =>
  typeof v === "string" ? !!v.trim() : hasCredentials(v) || hasCsrf(v);

function saveTokens(next) {
  try {
    sessionStorage.setItem(TKEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  });

  // Separate authentication credentials for every domain
  const [tokens, setTokens] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(TKEY) || "{}");
    } catch {
      return {};
    }
  });

  // Let the request runner store the newest CSRF values the server sends back.
  useEffect(() => {
    setCsrfRefreshHandler((origin, patch) =>
      setTokens((prev) => {
        const cur = prev[origin];
        // CSRF values AND the rotated session cookie are stored for this domain
        if (!cur || typeof cur !== "object") return prev;
        if (!cur.csrfEnabled && cur.type !== "session") return prev;
        const next = { ...prev, [origin]: { ...cur, ...patch } };
        saveTokens(next);
        return next;
      })
    );
    return () => setCsrfRefreshHandler(null);
  }, []);

  const login = async (username, password) => {
    const name = await loginRequest(username, password);
    try {
      sessionStorage.setItem(KEY, name);
    } catch {
      /* storage blocked – session lasts until refresh */
    }
    setUser(name);
  };

  const logout = () => {
    try {
      sessionStorage.removeItem(KEY);
      sessionStorage.removeItem(TKEY);
    } catch {
      /* ignore */
    }
    setUser(null);
    setTokens({});
  };

  /** Set (or clear, when value is empty) the credentials of one domain. */
  const setDomainToken = (origin, value) =>
    setTokens((prev) => {
      const next = { ...prev };
      if (value) next[origin] = value;
      else delete next[origin];
      saveTokens(next);
      return next;
    });

  /**
   * Merge tokens found in the uploaded file.
   * Credentials the user really typed (auth or CSRF) are kept; an EMPTY entry
   * (for example created by only touching the dropdown) never hides a token
   * from the file.
   */
  const seedTokens = (found = {}) =>
    setTokens((prev) => {
      const next = { ...found };
      for (const [origin, value] of Object.entries(prev)) {
        if (isFilled(value)) {
          // Keep what the user typed (for example only CSRF), and fill the
          // fields the user left empty from the file (for example the token).
          const fromFile = found[origin];
          if (fromFile && typeof fromFile === "object" && typeof value === "object") {
            const merged = { ...value };
            for (const [k, fv] of Object.entries(fromFile)) {
              if (merged[k] === "" || merged[k] === undefined) merged[k] = fv;
            }
            next[origin] = merged;
          } else {
            next[origin] = value;
          }
        } else if (!(origin in found)) {
          next[origin] = value;
        }
      }
      saveTokens(next);
      return next;
    });

  /** Forget every domain's credentials (used when the file is removed). */
  const clearTokens = () => {
    try {
      sessionStorage.removeItem(TKEY);
    } catch {
      /* ignore */
    }
    setTokens({});
  };

  return (
    <AuthContext.Provider
      value={{ user, login, logout, tokens, setDomainToken, seedTokens, clearTokens }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);