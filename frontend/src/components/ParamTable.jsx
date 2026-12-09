/** Renders inputs for path / query / header parameters. */
export default function ParamTable({ params, values, onChange }) {
  if (!params.length) {
    return <p className="muted">This endpoint has no parameters.</p>;
  }
  return (
    <table className="param-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        {params.map((p) => {
          const key = `${p.in}:${p.name}`;
          const schema = p.schema || p;
          return (
            <tr key={key}>
              <td>
                <div className="param-name">
                  {p.name}
                  {p.required && <span className="req"> *</span>}
                </div>
                <div className="muted small">
                  {schema.type || "string"} · in {p.in}
                </div>
                {p.description && <div className="muted small">{p.description}</div>}
              </td>
              <td>
                {schema.enum ? (
                  <select value={values[key] ?? ""} onChange={(e) => onChange(key, e.target.value)}>
                    <option value="">— select —</option>
                    {schema.enum.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder={p.required ? "required" : "optional"}
                    value={values[key] ?? ""}
                    onChange={(e) => onChange(key, e.target.value)}
                  />
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
