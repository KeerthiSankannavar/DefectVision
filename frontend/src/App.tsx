import { type ReactNode } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";

// Public site pages are preserved; the shell/navigation is unified below.
import {
  HomePage,
  ProductsPage,
  AnalysisPage,
  AuthDialog,
  type Page,
} from "./PublicSite";

// Inspector suite (protected).
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/DashboardPage";
import { InspectPage } from "./pages/InspectPage";
import { DefectHunterPage } from "./pages/DefectHunterPage";
import { ReportsPage } from "./pages/ReportsPage";
import { ReportDetailPage } from "./pages/ReportDetailPage";

// Original public site stylesheet; Inspector styles are additive.
import "./inspector.css";

const PUBLIC_PATHS: Record<Page, string> = {
  home: "/",
  products: "/products",
  analysis: "/analysis",
};

export const ROUTES = {
  home: "/",
  products: "/products",
  analysis: "/analysis",
  // "Report of Defect" is merged into Compare and Detect.
  compare: "/compare-and-detect",
  inspectLegacy: "/inspect",
  reportOfDefect: "/report-of-defect",
  login: "/login",
  signup: "/signup",
  dashboard: "/dashboard",
  defectHunter: "/defect-hunter",
  reports: "/reports",
  industryReport: "/industry-report",
  reportDetail: "/reports/:id",
} as const;

function useGo() {
  const navigate = useNavigate();
  return (next: Page) => {
    navigate(PUBLIC_PATHS[next]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
}

/** Shared shell: persistent left sidebar is visible on every route. */
function AppShell() {
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}

function HomeRoute() {
  const navigate = useNavigate();
  const { user } = useAuth();
  return (
    <HomePage
      onNavigate={(path) => navigate(path)}
      onStartInspection={() => navigate(user ? ROUTES.compare : ROUTES.login)}
      isAuthenticated={Boolean(user)}
      onLogin={() => navigate(ROUTES.login)}
    />
  );
}

function ProductsRoute() {
  const go = useGo();
  return <ProductsPage onNavigate={go} />;
}

function AnalysisRoute() {
  return <AnalysisPage />;
}

/**
 * Route guard. Unauthenticated users are sent to /login exactly once, with the
 * intended destination stored in router state so login can return them there.
 */
function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div
        className="min-h-[40vh] flex items-center justify-center text-sm text-[var(--text-secondary)]"
        role="status"
        aria-live="polite"
      >
        Loading…
      </div>
    );
  }
  if (!user) {
    return (
      <Navigate
        to={ROUTES.login}
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return <>{children}</>;
}

/** Login / signup route: resumes the originally requested destination after auth. */
function LoginPage({ mode }: { mode: "login" | "signup" }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading } = useAuth();
  const state = location.state as { from?: string } | null;
  const from = state?.from || ROUTES.home;

  if (!loading && user) {
    return <Navigate to={from} replace />;
  }

  return (
    <div className="max-w-5xl mx-auto">
      <AuthDialog
        initialMode={mode}
        onClose={() => navigate(ROUTES.home)}
        onSuccess={() => navigate(from, { replace: true })}
      />
    </div>
  );
}

/** Old /inspect links (including ?mode=batch) redirect to the consolidated route. */
function CompareRedirect() {
  const location = useLocation();
  return <Navigate to={`${ROUTES.compare}${location.search}`} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<AppShell />}>
              {/* Public routes */}
              <Route path={ROUTES.home} element={<HomeRoute />} />
              <Route path={ROUTES.login} element={<LoginPage mode="login" />} />
              <Route path={ROUTES.signup} element={<LoginPage mode="signup" />} />

              {/* Legacy / merged routes */}
              <Route path={ROUTES.inspectLegacy} element={<CompareRedirect />} />
              <Route
                path={ROUTES.reportOfDefect}
                element={<Navigate to={ROUTES.compare} replace />}
              />

              {/* Protected routes */}
              <Route
                path={ROUTES.products}
                element={
                  <ProtectedRoute>
                    <ProductsRoute />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.analysis}
                element={
                  <ProtectedRoute>
                    <AnalysisRoute />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.compare}
                element={
                  <ProtectedRoute>
                    <InspectPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.defectHunter}
                element={
                  <ProtectedRoute>
                    <DefectHunterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.dashboard}
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.reports}
                element={
                  <ProtectedRoute>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.industryReport}
                element={
                  <ProtectedRoute>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path={ROUTES.reportDetail}
                element={
                  <ProtectedRoute>
                    <ReportDetailPage />
                  </ProtectedRoute>
                }
              />
            </Route>

            <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </AuthProvider>
  );
}
