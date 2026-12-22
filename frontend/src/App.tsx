import { lazy, Suspense } from "react";
import { MotionConfig } from "framer-motion";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { AppLayout } from "./components/AppLayout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { DhundhguardProvider } from "./context/DhundhguardContext";
import { LandingPage } from "./pages/LandingPage";

const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const SafeRouteFusionPage = lazy(() =>
  import("./pages/SafeRouteFusionPage").then((m) => ({ default: m.SafeRouteFusionPage })),
);
const RiskDetailsPage = lazy(() =>
  import("./pages/RiskDetailsPage").then((m) => ({ default: m.RiskDetailsPage })),
);
const DeparturePlannerPage = lazy(() =>
  import("./pages/DeparturePlannerPage").then((m) => ({ default: m.DeparturePlannerPage })),
);
const ReportsPage = lazy(() =>
  import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
const MapPage = lazy(() => import("./pages/MapPage").then((m) => ({ default: m.MapPage })));
const SystemStatusPage = lazy(() =>
  import("./pages/SystemStatusPage").then((m) => ({ default: m.SystemStatusPage })),
);
const NotFoundPage = lazy(() =>
  import("./pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);

function PageLoader() {
  return (
    <div
      role="status"
      className="flex min-h-[260px] items-center justify-center text-sm text-slate-400"
    >
      Loading view...
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <DhundhguardProvider>
          <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/fusion" element={<SafeRouteFusionPage />} />
                  <Route path="/risk" element={<RiskDetailsPage />} />
                  <Route path="/planner" element={<DeparturePlannerPage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/map" element={<MapPage />} />
                  <Route path="/status" element={<SystemStatusPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </DhundhguardProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
