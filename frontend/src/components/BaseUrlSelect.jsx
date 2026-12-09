import { useState } from "react";

const CUSTOM = "__custom__";

/**
 * Base URL dropdown.
 * servers  : [{ id, baseUrl, host }]  from getServers(spec) / getConnection(spec).servers
 * value    : currently selected base URL (string)
 * onChange : (newBaseUrl) => void
 * className: pass the same class your old <input> used, so the look stays the same
 */
export default function BaseUrlSelect({ servers = [], value, onChange, className = "" }) {
  const isKnown = servers.some((s) => s.baseUrl === value);
  const [custom, setCustom] = useState(!isKnown && !!value);
  const showCustom = custom || (!isKnown && !!value);

  return (
    <>
      <select
        className={className}
        value={showCustom ? CUSTOM : value || ""}
        onChange={(e) => {
          if (e.target.value === CUSTOM) {
            setCustom(true);
          } else {
            setCustom(false);
            onChange(e.target.value);
          }
        }}
      >
        {!value && <option value="">Select base URL</option>}
        {servers.map((s) => (
          <option key={s.id} value={s.baseUrl}>
            {s.baseUrl}
          </option>
        ))}
        <option value={CUSTOM}>Other (type manually)…</option>
      </select>

      {showCustom && (
        <input
          className={className}
          style={{ marginTop: 8 }}
          placeholder="https://your-server.com"
          value={value || ""}
          onChange={(e) => onChange(e.target.value.trim().replace(/\/$/, ""))}
        />
      )}
    </>
  );
}