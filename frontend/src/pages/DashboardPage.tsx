import { lazy, Suspense, useRef } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  CloudRain,
  Droplets,
  Eye,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  Wind,
} from "lucide-react";
import { Link } from "react-router-dom";

import { LiveSensePanel } from "../components/LiveSensePanel";
import { LocationSelector } from "../components/LocationSelector";
import { OnboardingBanner } from "../components/OnboardingBanner";

const FogVisionPanel = lazy(() =>
  import("../components/FogVisionPanel").then((m) => ({ default: m.FogVisionPanel })),
);
import { useDhundhguard } from "../context/DhundhguardContext";
import {
  confidenceBadgeClass,
  formatCoords,
  formatDateTime,
  formatVisibility,
  labelForRisk,
  riskBadgeClass,
} from "../utils/formatters";

export function DashboardPage() {
  const {
    location,
    selectLocation,
    clearLocation,
    weather,
    assessment,
    loading,
    error,
    errorCode,
    refreshIntelligence,
    reports,
    setFogVisionResult,
  } = useDhundhguard();

  const liveSenseRef = useRef<HTMLDivElement | null>(null);
  const fogVisionRef = useRef<HTMLDivElement | null>(null);

  const wx = assessment?.weather ?? weather?.weather ?? null;
  const aq = assessment?.air_quality ?? weather?.air_quality ?? null;
  const risk = assessment?.risk ?? null;
  const confidence = assessment?.confidence ?? null;
  const sourceErrors = assessment
    ? Object.entries(assessment.sources).filter(([, src]) => src.status === "error")
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">
            Live Intelligence Dashboard
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
            Winter Commute Conditions
          </h1>
        </div>

        {location && (
          <button
            type="button"
            onClick={() => void refreshIntelligence()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-navy-700 bg-navy-900 px-3.5 py-2 text-xs font-medium text-cyan-300 transition hover:border-cyan-500/40 hover:bg-navy-850 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Refreshing..." : "Refresh Data"}
          </button>
        )}
      </div>

      <OnboardingBanner
        onFocusLocation={() => liveSenseRef.current?.scrollIntoView({ behavior: "smooth" })}
        onFocusCamera={() => fogVisionRef.current?.scrollIntoView({ behavior: "smooth" })}
      />

      <div ref={liveSenseRef}>
        <LiveSensePanel />
      </div>

      <LocationSelector
        selectedLocation={location}
        onSelect={selectLocation}
        onClear={clearLocation}
      />

      {!location && (
        <div className="rounded-xl border border-dashed border-navy-700 bg-navy-900/70 px-6 py-12 text-center">
          <Eye className="mx-auto h-8 w-8 text-cyan-400/70" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-white">No location selected yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
            Search for a place, allow browser geolocation, enter coordinates, or click on the{" "}
            <Link to="/map" className="text-cyan-300 underline underline-offset-2">
              interactive map
            </Link>{" "}
            to load live weather, air quality, risk, and confidence intelligence.
          </p>
        </div>
      )}

      {location && loading && !assessment && (
        <div
          role="status"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
        >
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-xl border border-navy-800 bg-navy-900"
            />
          ))}
        </div>
      )}

      {location && error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Unable to load live conditions
            </p>
            <p className="text-sm text-rose-100/90">{error}</p>
            {errorCode && (
              <p className="font-mono text-xs text-rose-200/75">error_code={errorCode}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void refreshIntelligence()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {location && assessment && (
        <div className="space-y-6">
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">Selected Location</p>
                <p className="mt-0.5 text-sm font-semibold text-white">{location.label}</p>
                <p className="font-mono text-xs text-cyan-300">
                  {formatCoords(location.latitude, location.longitude)}
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs uppercase tracking-wider text-slate-400">Last Updated</p>
                <p className="mt-0.5 font-mono text-xs text-slate-200">
                  {formatDateTime(assessment.observation_timestamp ?? assessment.retrieved_at)}
                </p>
                <p className="font-mono text-[11px] text-slate-500">
                  Retrieved {formatDateTime(assessment.retrieved_at)}
                </p>
              </div>
            </div>
          </div>

          {sourceErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-200"
            >
              <p className="font-semibold">Partial upstream data outage</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-100/90">
                {sourceErrors.map(([key, src]) => (
                  <li key={key}>
                    {key}: {src.error_message ?? "Unavailable"}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Primary Risk & Confidence Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-navy-700 bg-navy-900 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Winter Risk Score
                  </p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-4xl font-bold tabular-nums text-white">
                      {risk?.score !== null && risk?.score !== undefined
                        ? risk.score.toFixed(1)
                        : "—"}
                    </span>
                    <span className="font-mono text-sm text-slate-400">/ 100</span>
                  </div>
                </div>
                {risk && (
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeClass(risk.category)}`}
                  >
                    {labelForRisk(risk.category)}
                  </span>
                )}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                {risk?.explanation ?? "Risk assessment unavailable."}
              </p>
              <Link
                to="/risk"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
              >
                Inspect factor breakdown & precautions
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="rounded-xl border border-navy-700 bg-navy-900 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Independent Data Confidence
                  </p>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-4xl font-bold tabular-nums text-white">
                      {confidence ? confidence.score.toFixed(1) : "—"}
                    </span>
                    <span className="font-mono text-sm text-slate-400">/ 100</span>
                  </div>
                </div>
                {confidence && (
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${confidenceBadgeClass(confidence.classification)}`}
                  >
                    {confidence.classification}
                  </span>
                )}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                {confidence?.safety_notice}
              </p>
              {confidence && confidence.missing_data.length > 0 && (
                <p className="mt-2 text-xs text-amber-300">
                  Missing: {confidence.missing_data.join(", ")}
                </p>
              )}
            </div>
          </div>

          {/* Telemetry Metrics Grid */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <MetricCard
              icon={Thermometer}
              label="Temperature"
              value={wx?.temperature_c !== null && wx?.temperature_c !== undefined ? `${wx.temperature_c.toFixed(1)} °C` : "Unavailable"}
              unavailable={wx?.temperature_c === null || wx?.temperature_c === undefined}
            />
            <MetricCard
              icon={Eye}
              label="Visibility"
              value={formatVisibility(wx?.visibility_m)}
              unavailable={wx?.visibility_m === null || wx?.visibility_m === undefined}
              highlightWarning={wx?.visibility_m !== null && wx?.visibility_m !== undefined && wx.visibility_m <= 500}
            />
            <MetricCard
              icon={Droplets}
              label="Humidity"
              value={
                wx?.relative_humidity_pct !== null && wx?.relative_humidity_pct !== undefined
                  ? `${Math.round(wx.relative_humidity_pct)}%`
                  : "Unavailable"
              }
              unavailable={wx?.relative_humidity_pct === null || wx?.relative_humidity_pct === undefined}
            />
            <MetricCard
              icon={Wind}
              label="Wind Speed"
              value={
                wx?.wind_speed_kmh !== null && wx?.wind_speed_kmh !== undefined
                  ? `${wx.wind_speed_kmh.toFixed(1)} km/h`
                  : "Unavailable"
              }
              unavailable={wx?.wind_speed_kmh === null || wx?.wind_speed_kmh === undefined}
            />
            <MetricCard
              icon={CloudRain}
              label="Precipitation"
              value={
                wx?.precipitation_mm !== null && wx?.precipitation_mm !== undefined
                  ? `${wx.precipitation_mm.toFixed(2)} mm`
                  : "Unavailable"
              }
              unavailable={wx?.precipitation_mm === null || wx?.precipitation_mm === undefined}
            />
            <MetricCard
              icon={ShieldAlert}
              label="European AQI"
              value={
                aq?.european_aqi !== null && aq?.european_aqi !== undefined
                  ? `${Math.round(aq.european_aqi)} EAQI`
                  : "Unavailable"
              }
              sublabel={
                aq?.pm2_5 !== null && aq?.pm2_5 !== undefined
                  ? `PM2.5 ${aq.pm2_5.toFixed(1)} μg/m³`
                  : undefined
              }
              unavailable={aq?.european_aqi === null || aq?.european_aqi === undefined}
              highlightWarning={aq?.european_aqi !== null && aq?.european_aqi !== undefined && aq.european_aqi >= 80}
            />
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Link
              to="/planner"
              className="group rounded-xl border border-navy-700 bg-navy-900 p-4 transition hover:border-cyan-500/40"
            >
              <Clock className="h-4 w-4 text-cyan-400" />
              <p className="mt-2 text-sm font-semibold text-white group-hover:text-cyan-200">
                Departure Planner
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Compare hourly forecast windows and OSRM route details.
              </p>
            </Link>
            <Link
              to="/reports"
              className="group rounded-xl border border-navy-700 bg-navy-900 p-4 transition hover:border-cyan-500/40"
            >
              <ShieldCheck className="h-4 w-4 text-cyan-400" />
              <p className="mt-2 text-sm font-semibold text-white group-hover:text-cyan-200">
                Community Reports ({reports.length})
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Submit a road hazard or inspect recent commuter submissions.
              </p>
            </Link>
            <Link
              to="/map"
              className="group rounded-xl border border-navy-700 bg-navy-900 p-4 transition hover:border-cyan-500/40"
            >
              <Eye className="h-4 w-4 text-cyan-400" />
              <p className="mt-2 text-sm font-semibold text-white group-hover:text-cyan-200">
                Interactive Map
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Explore reports and click anywhere to load live conditions.
              </p>
            </Link>
          </div>
        </div>
      )}

      <div ref={fogVisionRef}>
        <Suspense
          fallback={
            <div className="rounded-xl border border-navy-700 bg-navy-900 p-5 text-xs text-slate-400">
              Loading FogVision module...
            </div>
          }
        >
          <FogVisionPanel
            weatherVisibilityM={wx?.visibility_m}
            weatherObservationTime={wx?.observation_time}
            onAnalysisChange={setFogVisionResult}
          />
        </Suspense>
      </div>
    </motion.div>
  );
}

interface MetricCardProps {
  icon: typeof Thermometer;
  label: string;
  value: string;
  sublabel?: string;
  unavailable?: boolean;
  highlightWarning?: boolean;
}

function MetricCard({
  icon: Icon,
  label,
  value,
  sublabel,
  unavailable,
  highlightWarning,
}: MetricCardProps) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        highlightWarning
          ? "border-amber-400/40 bg-amber-500/5"
          : "border-navy-700 bg-navy-900"
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-slate-400">
        <span className="text-[11px] font-medium uppercase tracking-wider">{label}</span>
        <Icon className={`h-3.5 w-3.5 ${highlightWarning ? "text-amber-300" : "text-cyan-400"}`} />
      </div>
      <p
        className={`mt-2 font-mono text-lg font-semibold tabular-nums ${
          unavailable ? "text-slate-500" : highlightWarning ? "text-amber-200" : "text-white"
        }`}
      >
        {value}
      </p>
      {sublabel && <p className="mt-0.5 font-mono text-[11px] text-slate-400">{sublabel}</p>}
    </div>
  );
}
