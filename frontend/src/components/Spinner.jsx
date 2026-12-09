/**
 * Spinner: a plain circular loading spinner.
 *   <Spinner />                          small spinner with the text "Loading"
 *   <Spinner size={16} tone="light" label="" />   inside a dark button
 *   <PageLoader label="Reading your file…" />     centered, for a whole screen
 */
export default function Spinner({ size = 12, label = "Loading", tone = "dark" }) {
  const border = Math.max(2, Math.round(size / 8));
  return (
    <span className="spn-wrap" role="status" aria-live="polite">
      <style>{css}</style>
      <span
        className={`spn ${tone === "light" ? "light" : ""}`}
        style={{ width: size, height: size, borderWidth: border }}
        aria-hidden="true"
      />
      {label ? <span className="spn-label">{label}</span> : <span className="spn-sr">Loading</span>}
    </span>
  );
}

export function PageLoader({ label = "Loading…" }) {
  return (
    <div className="spn-page">
      <style>{css}</style>
      <Spinner size={40} label={label} />
    </div>
  );
}

const css = `
.spn-wrap{display:inline-flex;align-items:center;gap:10px;color:#374151;font-size:15px}
.spn{display:inline-block;box-sizing:border-box;border-style:solid;border-color:#d5dbe3;border-top-color:#0f2a5c;border-radius:50%;animation:spn-rot .8s linear infinite;flex:none}
.spn.light{border-color:rgba(255,255,255,.35);border-top-color:#fff}
.spn-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.spn-page{display:flex;align-items:center;justify-content:center;min-height:50vh}
.spn-page .spn-wrap{flex-direction:column;gap:14px;font-size:16px}
@keyframes spn-rot{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spn{animation-duration:2.4s}}
`;