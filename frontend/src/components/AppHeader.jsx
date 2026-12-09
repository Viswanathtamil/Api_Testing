import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useSpec } from "../context/SpecContext.jsx";

/** Top bar shared by every signed-in page. Extra controls go in children. */
export default function AppHeader({ children }) {
  const { user, logout } = useAuth();
  const { reset } = useSpec();
  const navigate = useNavigate();

  const signOut = () => {
    reset();
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <header className="topbar">
      <Link to="/dashboard" className="brand">
        <span className="logo" aria-hidden="true">
          {"</>"}
        </span>
        API Test
      </Link>
      <div className="topbar-right">
        {children}
        <span className="user">
          <span className="avatar" aria-hidden="true">
            {(user || "?").charAt(0).toUpperCase()}
          </span>
          {user}
        </span>
        <button className="btn-ghost" onClick={signOut}>
          Log out
        </button>
      </div>
    </header>
  );
}
