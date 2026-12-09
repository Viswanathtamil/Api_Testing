// One shape for every HTTP method: a rounded pill, same height and padding,
// same minimum width, so GET, POST, PUT, PATCH and DELETE line up in a column.
const COLORS = {
  GET: "#4f7fe6",
  POST: "rgb(49 196 103)",
  PUT: "rgb(215 142 86)",
  PATCH: "rgb(70 159 152)",
  DELETE: "rgb(241 127 127)",
  HEAD: "#6b7280",
  OPTIONS: "#7c3aed",
};


export default function MethodBadge({ method }) {
  const m = String(method || "").toUpperCase();

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        minWidth: 72,
        padding: "4px 12px",
        borderRadius: 999,
        background: COLORS[m] || "#6b7280",
        color: "#fff",
        fontSize: 12,
        fontWeight: 700,
        lineHeight: 1.4,
        letterSpacing: ".02em",
        whiteSpace: "nowrap",
        verticalAlign: "middle",
      }}
    >
      {m}
    </span>
  );
}