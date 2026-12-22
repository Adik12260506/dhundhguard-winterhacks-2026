import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Clock,
  Info,
  Loader2,
  Navigation,
  Route,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

import { DepartureComparisonChart } from "../components/DepartureComparisonChart";
import { LeafletMap } from "../components/LeafletMap";
import { LocationSelector } from "../components/LocationSelector";
import { useDhundhguard } from "../context/DhundhguardContext";
import {
  fetchRouteAssessment,
  fetchRouteDepartureWindows,
} from "../services/dhundhguardService";
import type { SelectedLocation } from "../types/api";
import {
  confidenceBadgeClass,
  formatCoords,
  formatDateTime,
  formatHourLabel,
  formatVisibility,
  labelForRisk,
  riskBadgeClass,
} from "../utils/formatters";

export function DeparturePlannerPage() {
  const {
    location,
    selectLocation,
    reports,
    routeAssessment,
    setRouteAssessment,
    routeWindows,
    setRouteWindows,
  } = useDhundhguard();

  const [origin, setOrigin] = useState<SelectedLocation | null>(location);
  const [destination, setDestination] = useState<SelectedLocation | null>(null);
  const [departureTime, setDepartureTime] = useState("");
  const [maxSamples, setMaxSamples] = useState(5);
  const [windowCount, setWindowCount] = useState(8);
  const [selectedWindowTime, setSelectedWindowTime] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAssessRoute(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!origin || !destination) {
      setError("Please select both an origin and a destination to assess a route.");
      return;
    }

    setLoading(true);
    try {
      const isoDeparture = departureTime ? new Date(departureTime).toISOString() : undefined;

      // Run route assessment first so the backend populates the OSRM route and weather caches.
      const assessmentResult = await fetchRouteAssessment({
        originLat: origin.latitude,
        originLon: origin.longitude,
        destLat: destination.latitude,
        destLon: destination.longitude,
        departureTime: isoDeparture,
        maxSamples,
        minSpacingKm: 15,
      });
      setRouteAssessment(assessmentResult.data);

      const windowsResult = await fetchRouteDepartureWindows({
        originLat: origin.latitude,
        originLon: origin.longitude,
        destLat: destination.latitude,
        destLon: destination.longitude,
        startTime: isoDeparture,
        windowCount,
        intervalHours: 2,
        maxSamples,
        minSpacingKm: 15,
      });
      setRouteWindows(windowsResult.data);
      setSelectedWindowTime(
        windowsResult.data.recommended_window?.departure_time ??
          windowsResult.data.windows[0]?.departure_time ??
          null,
      );

      if (
        !location ||
        location.latitude !== origin.latitude ||
        location.longitude !== origin.longitude
      ) {
        selectLocation(origin);
      }
    } catch (err) {
      setRouteAssessment(null);
      setRouteWindows(null);
      setSelectedWindowTime(null);
      setError(err instanceof Error ? err.message : "Failed to assess route conditions.");
    } finally {
      setLoading(false);
    }
  }

  const activeWindow = routeWindows?.windows.find(
    (w) => w.departure_time === selectedWindowTime,
  ) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">
          Route Assessment & Smart Departure Planner
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
          Route-Based Winter Travel Analysis
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Generates an OSRM route, samples weather & air quality checkpoints along the polyline,
          and compares upcoming departure windows using cached forecasts.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LocationSelector
          title="Origin"
          selectedLocation={origin}
          onSelect={setOrigin}
          onClear={() => setOrigin(null)}
          compact
        />
        <LocationSelector
          title="Destination"
          selectedLocation={destination}
          onSelect={setDestination}
          onClear={() => setDestination(null)}
          compact
        />
      </div>

      <form
        onSubmit={(e) => void handleAssessRoute(e)}
        className="rounded-xl border border-navy-700 bg-navy-900 p-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-1">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Selected Route
            </p>
            <p className="mt-1 truncate text-xs text-slate-200">
              From:{" "}
              <span className="font-mono text-cyan-300">
                {origin ? formatCoords(origin.latitude, origin.longitude) : "Not set"}
              </span>
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-200">
              To:{" "}
              <span className="font-mono text-cyan-300">
                {destination ? formatCoords(destination.latitude, destination.longitude) : "Not set"}
              </span>
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Departure Time
            </span>
            <input
              type="datetime-local"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Max Sample Points
            </span>
            <select
              value={maxSamples}
              onChange={(e) => setMaxSamples(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value={3}>Up to 3 points</option>
              <option value={5}>Up to 5 points</option>
              <option value={7}>Up to 7 points</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Departure Windows
            </span>
            <select
              value={windowCount}
              onChange={(e) => setWindowCount(Number(e.target.value))}
              className="mt-1.5 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value={6}>6 windows (12h)</option>
              <option value={8}>8 windows (16h)</option>
              <option value={12}>12 windows (24h)</option>
            </select>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {error ? (
            <p role="alert" className="text-xs text-rose-300">
              {error}
            </p>
          ) : (
            <p className="text-xs text-slate-400">
              Uses OpenStreetMap/OSRM routing + cached Open-Meteo forecasts. Respects provider rate
              limits.
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-navy-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Navigation className="h-4 w-4" />
            )}
            {loading ? "Assessing Route..." : "Assess Route & Departure Windows"}
          </button>
        </div>
      </form>

      {routeAssessment && (
        <div className="space-y-6">
          {/* Route Risk Summary */}
          <section className="rounded-xl border border-navy-700 bg-navy-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-navy-800 pb-4">
              <div className="flex items-center gap-2">
                <Route className="h-4 w-4 text-cyan-400" />
                <h2 className="text-base font-semibold text-white">Route Risk Summary</h2>
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeClass(routeAssessment.summary.overall_risk_category)}`}
              >
                {routeAssessment.summary.overall_risk_score !== null
                  ? `${routeAssessment.summary.overall_risk_score.toFixed(1)}/100 • `
                  : ""}
                {labelForRisk(routeAssessment.summary.overall_risk_category)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg border border-navy-800 bg-navy-950 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Distance</p>
                <p className="mt-1 font-mono text-lg font-semibold text-white">
                  {routeAssessment.route.distance_km?.toFixed(2) ?? "—"} km
                </p>
              </div>
              <div className="rounded-lg border border-navy-800 bg-navy-950 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Est. Duration</p>
                <p className="mt-1 font-mono text-lg font-semibold text-white">
                  {routeAssessment.route.duration_minutes?.toFixed(0) ?? "—"} min
                </p>
              </div>
              <div className="rounded-lg border border-navy-800 bg-navy-950 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">Confidence</p>
                <p className="mt-1 font-mono text-lg font-semibold text-cyan-300">
                  {routeAssessment.summary.average_confidence_score.toFixed(0)}/100
                </p>
                <span
                  className={`mt-1 inline-flex rounded border px-1.5 py-0.5 text-[10px] capitalize ${confidenceBadgeClass(routeAssessment.summary.confidence_classification)}`}
                >
                  {routeAssessment.summary.confidence_classification}
                </span>
              </div>
              <div className="rounded-lg border border-navy-800 bg-navy-950 p-3">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Highest-Risk Section
                </p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {routeAssessment.summary.highest_risk_sample?.label ?? "Unavailable"}
                </p>
                <p className="font-mono text-[11px] text-slate-400">
                  {routeAssessment.summary.highest_risk_sample
                    ? `${routeAssessment.summary.highest_risk_sample.distance_from_origin_km.toFixed(1)} km • ${routeAssessment.summary.highest_risk_sample.risk_score?.toFixed(1) ?? "—"}/100`
                    : "No scored segment"}
                </p>
              </div>
            </div>

            {routeAssessment.summary.environmental_indicators.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Environmental Indicators
                </p>
                <ul className="flex flex-wrap gap-2">
                  {routeAssessment.summary.environmental_indicators.map((ind) => (
                    <li
                      key={ind}
                      className="rounded-lg border border-navy-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200"
                    >
                      {ind}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {routeAssessment.summary.warnings.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100"
              >
                <p className="flex items-center gap-1.5 font-semibold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Coverage & Safety Warnings
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {routeAssessment.summary.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {routeAssessment.summary.missing_data.length > 0 && (
              <p className="text-xs text-slate-400">
                <span className="font-semibold text-slate-300">Missing data:</span>{" "}
                {routeAssessment.summary.missing_data.join(", ")}
              </p>
            )}

            <div className="flex flex-col gap-1.5 rounded-lg border border-navy-800 bg-navy-950 p-3 text-xs text-slate-400">
              <p className="flex items-start gap-2">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                {routeAssessment.summary.estimate_notice}
              </p>
              <p className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                {routeAssessment.summary.safety_notice}
              </p>
            </div>
          </section>

          {/* Interactive Route Map with Environmental Risk Markers */}
          <LeafletMap
            selectedLocation={origin}
            reports={reports}
            routeGeometry={routeAssessment.route.geometry}
            routeSamples={routeAssessment.samples}
            heightClass="h-[420px]"
          />

          {/* Smart Departure Planner Chart + Recommendation Explanation */}
          {routeWindows && (
            <div className="space-y-4">
              <section
                className={`rounded-xl border p-5 ${
                  routeWindows.recommendation_supported
                    ? "border-cyan-500/40 bg-navy-900"
                    : "border-amber-400/35 bg-amber-500/5"
                }`}
              >
                <p
                  className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${
                    routeWindows.recommendation_supported ? "text-cyan-300" : "text-amber-300"
                  }`}
                >
                  {routeWindows.recommendation_supported ? (
                    <Sparkles className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  {routeWindows.recommendation_supported
                    ? "Recommended Departure Window"
                    : "No Reliable Recommendation Available"}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">
                  {routeWindows.recommendation_explanation}
                </p>
                <p className="mt-2 text-xs text-slate-400">{routeWindows.estimate_notice}</p>
              </section>

              <DepartureComparisonChart
                windows={routeWindows.windows}
                selectedTime={selectedWindowTime}
                onSelectWindow={setSelectedWindowTime}
              />

              {activeWindow && (
                <section className="rounded-xl border border-navy-700 bg-navy-900 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      Window Details: {formatHourLabel(activeWindow.departure_time)}
                    </h3>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${riskBadgeClass(activeWindow.risk_category)}`}
                    >
                      {activeWindow.risk_score !== null
                        ? `${activeWindow.risk_score.toFixed(1)}/100 • `
                        : ""}
                      {labelForRisk(activeWindow.risk_category)}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs md:grid-cols-4">
                    <p className="text-slate-300">
                      Confidence:{" "}
                      <span className="font-mono text-cyan-300">
                        {activeWindow.confidence_score.toFixed(0)}/100
                      </span>
                    </p>
                    <p className="text-slate-300">
                      Forecast coverage:{" "}
                      <span className="font-mono text-white">
                        {Math.round(activeWindow.forecast_coverage * 100)}%
                      </span>
                    </p>
                    <p className="text-slate-300">
                      Min visibility:{" "}
                      <span className="font-mono text-white">
                        {formatVisibility(activeWindow.min_visibility_m)}
                      </span>
                    </p>
                    <p className="text-slate-300">
                      Peak EAQI:{" "}
                      <span className="font-mono text-white">
                        {activeWindow.max_european_aqi !== null
                          ? Math.round(activeWindow.max_european_aqi)
                          : "Unavailable"}
                      </span>
                    </p>
                  </div>
                  {activeWindow.major_risk_changes.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-slate-300">
                      {activeWindow.major_risk_changes.map((chg) => (
                        <li key={chg}>{chg}</li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          )}

          {/* Sampled Checkpoints Table */}
          <section className="overflow-hidden rounded-xl border border-navy-700 bg-navy-900">
            <div className="flex items-center justify-between border-b border-navy-800 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">
                  Sampled Route Checkpoints ({routeAssessment.sampling_policy.actual_samples} of max{" "}
                  {routeAssessment.sampling_policy.max_samples})
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                ETA based on OSRM duration
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-navy-800 bg-navy-950/60 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Checkpoint</th>
                    <th className="px-4 py-3">ETA</th>
                    <th className="px-4 py-3">Risk</th>
                    <th className="px-4 py-3">Visibility</th>
                    <th className="px-4 py-3">Temp</th>
                    <th className="px-4 py-3">EAQI</th>
                    <th className="px-4 py-3">Confidence</th>
                    <th className="px-4 py-3">Freshness</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800 font-mono">
                  {routeAssessment.samples.map((pt) => (
                    <tr key={pt.index} className="hover:bg-navy-850/60">
                      <td className="px-4 py-3 font-sans text-slate-200">
                        <div className="font-medium text-white">{pt.label}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {pt.distance_from_origin_km.toFixed(1)} km
                        </div>
                      </td>
                      <td className="px-4 py-3 font-sans text-slate-300">
                        {formatDateTime(pt.estimated_arrival_time)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${riskBadgeClass(pt.risk_category)}`}
                        >
                          {pt.risk_score !== null ? `${pt.risk_score.toFixed(1)} • ` : ""}
                          {labelForRisk(pt.risk_category)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        {formatVisibility(pt.weather?.visibility_m)}
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        {pt.weather?.temperature_c !== null && pt.weather?.temperature_c !== undefined
                          ? `${pt.weather.temperature_c.toFixed(1)} °C`
                          : "Unavailable"}
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        {pt.air_quality?.european_aqi !== null &&
                        pt.air_quality?.european_aqi !== undefined
                          ? Math.round(pt.air_quality.european_aqi)
                          : "Unavailable"}
                      </td>
                      <td className="px-4 py-3 text-cyan-300">
                        {pt.confidence_score.toFixed(0)}% ({pt.confidence_classification})
                      </td>
                      <td className="px-4 py-3 text-slate-400">
                        {pt.observation_age_minutes !== null
                          ? `${pt.observation_age_minutes.toFixed(0)}m`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
