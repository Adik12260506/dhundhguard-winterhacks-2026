import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";

import { useDhundhguard } from "../context/DhundhguardContext";
import { formatCoords, formatDateTime } from "../utils/formatters";

type PermissionStateLabel = "granted" | "prompt" | "denied" | "unsupported" | "unknown";

const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 12000,
  maximumAge: 60000,
};

const INACCURATE_WARN_METERS = 250;
const COARSE_WARN_METERS = 1000;

function permissionBadgeClass(status: PermissionStateLabel): string {
  switch (status) {
    case "granted":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-300";
    case "denied":
      return "border-rose-500/35 bg-rose-500/10 text-rose-300";
    case "unsupported":
      return "border-amber-400/35 bg-amber-500/10 text-amber-200";
    case "prompt":
      return "border-cyan-400/35 bg-cyan-500/10 text-cyan-200";
    default:
      return "border-slate-600 bg-navy-850 text-slate-300";
  }
}

export function LiveSensePanel() {
  const {
    location,
    selectLocation,
    error: intelError,
    nearbyReports,
    nearbyReportsLoading,
    nearbyReportsError,
  } = useDhundhguard();

  const [permission, setPermission] = useState<PermissionStateLabel>(() =>
    typeof navigator !== "undefined" && navigator.geolocation ? "unknown" : "unsupported",
  );
  const [requesting, setRequesting] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [manualLat, setManualLat] = useState("");
  const [manualLon, setManualLon] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  // Read existing permission state passively (never triggers a prompt).
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPermission("unsupported");
      return;
    }
    if (!navigator.permissions || typeof navigator.permissions.query !== "function") {
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;
    const handleChange = () => {
      if (!cancelled && permStatus) {
        setPermission(permStatus.state);
      }
    };

    navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((status) => {
        if (cancelled) {
          return;
        }
        permStatus = status;
        setPermission(status.state);
        status.addEventListener?.("change", handleChange);
      })
      .catch(() => {
        // Leave permission status as "unknown" on browsers that reject the query.
      });

    return () => {
      cancelled = true;
      permStatus?.removeEventListener?.("change", handleChange);
    };
  }, []);

  const requestCurrentLocation = useCallback(() => {
    setGeoError(null);
    setManualError(null);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPermission("unsupported");
      setGeoError(
        "This browser does not support geolocation. Enter coordinates manually below.",
      );
      setShowManualFallback(true);
      return;
    }

    setRequesting(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setRequesting(false);
        setPermission("granted");
        setShowManualFallback(false);

        const lat = Number(position.coords.latitude.toFixed(5));
        const lon = Number(position.coords.longitude.toFixed(5));
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : undefined;
        const fixTimestamp = Number.isFinite(position.timestamp)
          ? new Date(position.timestamp).toISOString()
          : new Date().toISOString();

        selectLocation({
          latitude: lat,
          longitude: lon,
          label: `LiveSense GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
          source: "geolocation",
          accuracyMeters,
          timestamp: fixTimestamp,
        });
      },
      (err) => {
        setRequesting(false);
        if (err.code === err.PERMISSION_DENIED) {
          setPermission("denied");
          setGeoError(
            "Location permission was denied. Grant permission in browser settings or enter coordinates manually below.",
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError(
            "Current position is unavailable from your device or network. Try again or enter coordinates manually.",
          );
        } else {
          setGeoError(
            "Location request timed out. Retry in an open area or enter coordinates manually.",
          );
        }
        setShowManualFallback(true);
      },
      GEOLOCATION_OPTIONS,
    );
  }, [selectLocation]);

  function handleManualSubmit(event: FormEvent) {
    event.preventDefault();
    setManualError(null);
    const lat = Number(manualLat);
    const lon = Number(manualLon);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setManualError("Latitude must be a number between -90 and 90.");
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setManualError("Longitude must be a number between -180 and 180.");
      return;
    }

    selectLocation({
      latitude: Number(lat.toFixed(5)),
      longitude: Number(lon.toFixed(5)),
      label: `Manual Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      source: "coordinates",
      timestamp: new Date().toISOString(),
    });
    setGeoError(null);
    setShowManualFallback(false);
  }

  const isGpsActive = location?.source === "geolocation";
  const accuracy = isGpsActive ? location.accuracyMeters : undefined;
  const isCoarse = accuracy !== undefined && accuracy > COARSE_WARN_METERS;
  const isInaccurate = accuracy !== undefined && accuracy > INACCURATE_WARN_METERS;

  return (
    <section
      aria-labelledby="livesense-heading"
      className="rounded-xl border border-navy-700 bg-navy-900 p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
              <Crosshair className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 id="livesense-heading" className="text-base font-semibold text-white">
              LIVESENSE — GPS Location Intelligence
            </h2>
            <span
              data-testid="livesense-permission"
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wide ${permissionBadgeClass(permission)}`}
            >
              Permission: {permission}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Explicit one-shot GPS lookup (no continuous tracking). Coordinates are held in memory
            only and never saved to the database.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={requestCurrentLocation}
            disabled={requesting}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-navy-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {requesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isGpsActive ? (
              <RefreshCw className="h-3.5 w-3.5" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            {requesting
              ? "Locating..."
              : isGpsActive
                ? "Refresh Location"
                : "Use My Location"}
          </button>
          <button
            type="button"
            onClick={() => setShowManualFallback((prev) => !prev)}
            className="rounded-lg border border-navy-700 bg-navy-850 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
          >
            {showManualFallback ? "Hide Manual Entry" : "Manual Entry"}
          </button>
        </div>
      </div>

      {geoError && (
        <div
          role="alert"
          className="space-y-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-100"
        >
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{geoError}</span>
          </p>
          {permission === "denied" && (
            <p className="pl-6 text-[11px] text-rose-200/85">
              Recovery: Open browser site settings (address-bar lock icon) → set Location to Allow →
              click Use My Location again, or enter coordinates manually below.
            </p>
          )}
        </div>
      )}

      {isGpsActive && location && (
        <div className="space-y-3 rounded-xl border border-navy-800 bg-navy-950 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Coordinates</p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-cyan-300">
                {formatCoords(location.latitude, location.longitude)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">
                Estimated Accuracy
              </p>
              <p
                className={`mt-0.5 font-mono text-xs font-semibold ${
                  isInaccurate ? "text-amber-300" : "text-white"
                }`}
              >
                {accuracy !== undefined ? `±${accuracy} m` : "Unavailable"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Fix Timestamp</p>
              <p className="mt-0.5 font-mono text-xs text-slate-200">
                {formatDateTime(location.timestamp)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">
                Nearby Reports (25 km)
              </p>
              <p className="mt-0.5 font-mono text-xs text-white">
                {nearbyReportsLoading
                  ? "Loading..."
                  : nearbyReportsError
                    ? "Unavailable"
                    : `${nearbyReports.length} active`}
              </p>
            </div>
          </div>

          {isInaccurate && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 p-2.5 text-xs text-amber-100"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>
                {isCoarse
                  ? `GPS accuracy is coarse (±${accuracy} m). Conditions may differ at your exact road — consider entering coordinates manually.`
                  : `GPS accuracy is lower than ideal (±${accuracy} m). Treat coordinates as approximate.`}
              </span>
            </div>
          )}

          {(intelError || nearbyReportsError) && (
            <p role="alert" className="text-xs text-rose-300">
              {intelError || nearbyReportsError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
              GPS positions are estimates, not perfectly precise, and are never persisted to the
              backend database.
            </span>
            <Link
              to="/map"
              className="inline-flex items-center gap-1 font-medium text-cyan-300 hover:text-cyan-200"
            >
              <MapPin className="h-3 w-3" />
              View marker & accuracy circle on map
            </Link>
          </div>
        </div>
      )}

      {showManualFallback && (
        <form
          onSubmit={handleManualSubmit}
          className="grid grid-cols-1 gap-2 rounded-lg border border-navy-700 bg-navy-950 p-3 sm:grid-cols-3"
        >
          <input
            type="number"
            step="any"
            value={manualLat}
            onChange={(e) => setManualLat(e.target.value)}
            placeholder="Latitude (-90 to 90)"
            aria-label="Manual latitude"
            className="rounded-lg border border-navy-700 bg-navy-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <input
            type="number"
            step="any"
            value={manualLon}
            onChange={(e) => setManualLon(e.target.value)}
            placeholder="Longitude (-180 to 180)"
            aria-label="Manual longitude"
            className="rounded-lg border border-navy-700 bg-navy-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            Use Manual Coordinates
          </button>
          {manualError && (
            <p role="alert" className="text-xs text-rose-300 sm:col-span-3">
              {manualError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
