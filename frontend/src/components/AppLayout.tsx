import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  Clock,
  Compass,
  LayoutDashboard,
  Layers,
  Map as MapIcon,
  Menu,
  ShieldCheck,
  X,
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router-dom";

import { env } from "../config/env";
import { useDhundhguard } from "../context/DhundhguardContext";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/fusion", label: "Fusion", icon: Layers },
  { to: "/risk", label: "Risk Details", icon: AlertTriangle },
  { to: "/planner", label: "Planner", icon: Clock },
  { to: "/reports", label: "Reports", icon: Compass },
  { to: "/map", label: "Map", icon: MapIcon },
  { to: "/status", label: "Health", icon: Activity },
];

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { location } = useDhundhguard();

  return (
    <div className="min-h-screen bg-navy-950 text-slate-100">
      <header className="sticky top-0 z-40 border-b border-navy-800 bg-navy-950/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex shrink-0 items-center gap-2.5"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-cyan-300">
              <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-wider text-white">
              {env.appName}
            </span>
          </Link>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                    isActive
                      ? "bg-navy-800 text-cyan-300 border border-cyan-500/25"
                      : "text-slate-300 hover:bg-navy-900 hover:text-white border border-transparent"
                  }`
                }
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <Link
              to="/dashboard"
              className="max-w-[200px] truncate rounded-full border border-navy-700 bg-navy-900 px-3 py-1 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-200"
              title={location ? location.label : "No location selected"}
            >
              {location ? location.label : "Select location"}
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-navy-700 bg-navy-900 text-slate-200 hover:border-cyan-500/40 hover:text-white md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {mobileOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-navy-800 bg-navy-900 px-4 py-3 md:hidden"
          >
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      isActive
                        ? "border border-cyan-500/30 bg-navy-800 text-cyan-300"
                        : "border border-transparent text-slate-300 hover:bg-navy-850 hover:text-white"
                    }`
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Outlet />
      </main>

      <footer className="mt-12 border-t border-navy-800/80 py-6 text-center text-xs text-slate-500">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p>
            DHUNDHGUARD uses live Open-Meteo weather/air-quality and OpenStreetMap/OSRM services.
            Risk scores are heuristic decision-support indicators — not officially certified.
          </p>
        </div>
      </footer>
    </div>
  );
}
