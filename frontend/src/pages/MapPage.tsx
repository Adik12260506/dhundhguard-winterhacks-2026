import { MapPin, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";

import { LeafletMap } from "../components/LeafletMap";
import { LocationSelector } from "../components/LocationSelector";
import { useDhundhguard } from "../context/DhundhguardContext";
import {
  formatCoords,
  formatVisibility,
  labelForRisk,
} from "../utils/formatters";

export function MapPage() {
  const {
    location,
    selectLocation,
    clearLocation,
    assessment,
    reports,
    reportsLoading,
    refreshReports,
    routeAssessment,
    latestPlan,
  } = useDhundhguard();

  const summary = assessment
    ? `Risk: ${assessment.risk.score?.toFixed(1) ?? "—"}/100 (${labelForRisk(assessment.risk.category)}) • Visibility: ${formatVisibility(assessment.weather?.visibility_m)} • Confidence: ${assessment.confidence.score.toFixed(0)}%`
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">
            Interactive Map
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
            Leaflet & OpenStreetMap View
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Click anywhere on the map to select coordinates and load live weather, risk, and
            confidence data. Community hazard reports appear as severity-colored markers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshReports()}
          disabled={reportsLoading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3.5 py-2 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${reportsLoading ? "animate-spin" : ""}`} />
          Reload Markers ({reports.length})
        </button>
      </div>

      <LocationSelector
        selectedLocation={location}
        onSelect={selectLocation}
        onClear={clearLocation}
        compact
      />

      <LeafletMap
        selectedLocation={location}
        selectedSummary={summary}
        reports={reports}
        routeGeometry={
          routeAssessment?.route.status === "ok"
            ? routeAssessment.route.geometry
            : latestPlan?.route?.status === "ok"
              ? latestPlan.route.geometry
              : []
        }
        routeSamples={routeAssessment?.samples ?? []}
        onPickCoordinates={(lat, lon) =>
          selectLocation({
            latitude: lat,
            longitude: lon,
            label: `Map Point (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
            source: "map",
          })
        }
        heightClass="h-[520px]"
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-navy-700 bg-navy-900 px-5 py-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
            {location?.source === "geolocation" ? "GPS location + accuracy circle" : "Selected location"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-slate-400 bg-navy-950" />
            Dense fog
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rotate-45 border border-sky-400 bg-navy-950" />
            Poor visibility
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-rose-400 bg-navy-950" />
            Road blockage
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-orange-400 bg-navy-950" />
            Accident
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-blue-400 bg-navy-950" />
            Waterlogging
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-dashed border-amber-400 bg-navy-950" />
            Other hazard
          </span>
        </div>

        {location ? (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-mono text-cyan-300">
              <MapPin className="h-3.5 w-3.5" />
              {formatCoords(location.latitude, location.longitude)}
            </span>
            <Link
              to="/dashboard"
              className="font-medium text-cyan-300 underline underline-offset-4 hover:text-cyan-200"
            >
              Open Dashboard
            </Link>
          </div>
        ) : (
          <span className="text-slate-400">Click the map to pick a location</span>
        )}
      </div>
    </div>
  );
}
