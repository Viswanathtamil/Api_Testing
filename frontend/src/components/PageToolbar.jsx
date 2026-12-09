import { useLocation, useNavigate } from "react-router-dom";
import Spinner from "./Spinner.jsx";

/**
 * PageToolbar: put it at the top of every screen.
 *
 *   <PageToolbar title="jsonplaceholder.typicode.com"
 *                onRefresh={reload} refreshing={loading} />
 *
 * Back    goes to the previous screen. With no history it goes to `backTo`.
 *         It is hidden on the home screen ("/").
 * Refresh shows only when you pass onRefresh. While `refreshing` is true it
 *         shows a spinner and is disabled.
 */
export default function PageToolbar({ title, backTo = "/", showBack = true, tone = "dark", onRefresh, refreshing = false }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const atRoot = pathname === "/";

  const goBack = () => {
    // react-router keeps the position in the history stack in history.state.idx
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate(backTo);
  };

  return (
    <div className={`ptb ${tone === "light" ? "light" : ""}`}>
      <style>{css}</style>
      <div className="ptb-side">
        {showBack && !atRoot && (
          <button className="ptb-btn" onClick={goBack}>
            <span aria-hidden="true">←</span> Back
          </button>
        )}
      </div>
      {title && <h2 className="ptb-title">{title}</h2>}
      <div className="ptb-side ptb-right">
        {onRefresh && (
          <button className="ptb-btn" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <Spinner size={14} label="" tone={tone === "light" ? "light" : "dark"} /> : <span aria-hidden="true">↻</span>} Refresh
          </button>
        )}
      </div>
    </div>
  );
}

const css = `
.ptb{display:flex;align-items:center;gap:16px;padding:14px 0;margin-bottom:8px}
.ptb-side{flex:1;display:flex}
.ptb-right{justify-content:flex-end}
.ptb-title{margin:0;font-size:20px;text-align:center;word-break:break-all}
.ptb-btn{display:inline-flex;align-items:center;gap:8px;border:1px solid #0f2a5c;background:#fff;color:#0f2a5c;border-radius:999px;padding:9px 18px;font-size:15px;font-weight:600;cursor:pointer}
.ptb-btn:hover:not(:disabled){background:#0f2a5c;color:#fff}
.ptb-btn:disabled{opacity:.6;cursor:not-allowed}
.ptb-btn:focus-visible{outline:2px solid #1d4ed8;outline-offset:2px}
.ptb.light{padding:0;margin:0}
.ptb.light .ptb-btn{border-color:rgba(255,255,255,.75);background:transparent;color:#fff}
.ptb.light .ptb-btn:hover:not(:disabled){background:#fff;color:#0f2a5c}
@media (max-width:640px){.ptb{flex-wrap:wrap}.ptb-title{order:3;flex-basis:100%;text-align:left}}
`;