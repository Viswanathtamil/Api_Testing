import { Routes, Route, Navigate } from "react-router-dom";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ModulePage from "./pages/ModulePage.jsx";
import StatusPage from "./pages/StatusPage.jsx";
import NavigationLoader from "./components/NavigationLoader.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import { useSpec } from "./context/SpecContext.jsx";

/** Only logged-in users can open these pages. */
function Private({ children }) {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
}

/** Module / status pages need an uploaded file. */
function NeedsFile({ children }) {
  const { spec } = useSpec();
  return spec ? children : <Navigate to="/dashboard" replace />;
}

export default function App() {
  const { user } = useAuth();
  return (
    <>
    <NavigationLoader />
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route path="/register" element={user ? <Navigate to="/dashboard" replace /> : <RegisterPage />} />
      <Route
        path="/dashboard"
        element={
          <Private>
            <DashboardPage />
          </Private>
        }
      />
      <Route
        path="/module/:name"
        element={
          <Private>
            <NeedsFile>
              <ModulePage />
            </NeedsFile>
          </Private>
        }
      />
      <Route
        path="/status/:name"
        element={
          <Private>
            <NeedsFile>
              <StatusPage />
            </NeedsFile>
          </Private>
        }
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </>
  );
}