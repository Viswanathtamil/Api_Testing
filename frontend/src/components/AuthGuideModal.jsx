import { useEffect, useState } from "react";
import { AUTH_TYPES } from "../utils/token.js";

function CopyLine({ text }) {
  const [label, setLabel] = useState("Copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied");
    } catch {
      setLabel("Failed");
    }
    setTimeout(() => setLabel("Copy"), 1400);
  };
  return (
    <div className="ag-codebox">
      <code>{text}</code>
      <button type="button" className="ag-copy" onClick={copy}>
        {label}
      </button>
    </div>
  );
}

/** Props: open, onClose, selectedType (key such as "bearer") */
export default function AuthGuideModal({ open, onClose, selectedType }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ag-modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ag-dialog" role="dialog" aria-modal="true" aria-labelledby="ag-title">
        <div className="ag-head">
          <h2 id="ag-title">Auth guide</h2>
          <button type="button" className="ag-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="ag-body">
          <p className="ag-muted">Your current selection opens automatically.</p>

          {AUTH_TYPES.map((a) => (
            <details key={`${a.key}-${selectedType === a.key}`} open={selectedType === a.key}>
              <summary>
                <span>{a.label}</span>
                {selectedType === a.key && <span className="ag-tag">Selected</span>}
              </summary>
              <div className="ag-sec">
                <ul>
                  {a.use.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                </ul>
                {a.fields.length > 0 && (
                  <>
                    <h4>You enter</h4>
                    <ul>
                      {a.fields.map((f) => (
                        <li key={f.id}>{f.label}</li>
                      ))}
                    </ul>
                  </>
                )}
                {a.example && (
                  <>
                    <h4>Header sent</h4>
                    {a.example.split("\n").map((l) => (
                      <CopyLine key={l} text={l} />
                    ))}
                  </>
                )}
              </div>
            </details>
          ))}

          <details>
            <summary>
              <span>Quick comparison</span>
            </summary>
            <div className="ag-sec ag-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>You enter</th>
                    <th>Header</th>
                  </tr>
                </thead>
                <tbody>
                  {AUTH_TYPES.map((a) => (
                    <tr key={a.key}>
                      <td>{a.label}</td>
                      <td>
                        {a.fields.length
                          ? a.fields.map((f) => f.label.replace(/ \(.*\)/, "")).join(", ")
                          : "Nothing"}
                      </td>
                      <td>{a.example ? a.example.split("\n")[0].split(":")[0] : "None"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}