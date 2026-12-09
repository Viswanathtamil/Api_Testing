import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import Spinner from "./Spinner.jsx";

/** Full-screen loading screen shown briefly on first load and on every page change. */
export default function NavigationLoader() {
  const { pathname } = useLocation();
  const [show, setShow] = useState(true);

  useEffect(() => {
    setShow(true);
    const t = setTimeout(() => setShow(false), 700);
    return () => clearTimeout(t);
  }, [pathname]);

  if (!show) return null;
  return (
    <div className="nav-loader">
      <style>{css}</style>
      <Spinner size={44} label="Loading…" />
    </div>
  );
}

const css = `
.nav-loader{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.9)}
.nav-loader .spn-wrap{flex-direction:column;gap:14px;font-size:16px}
`;