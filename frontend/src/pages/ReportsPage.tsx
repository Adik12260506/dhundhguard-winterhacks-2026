import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";

import { useDhundhguard } from "../context/DhundhguardContext";
import {
  fetchHazardReports,
  fetchHazardReportsSummary,
  fetchNearbyHazardReports,
  submitHazardReport,
} from "../services/dhundhguardService";
import type {
  HazardReportRecord,
  HazardReportsSummaryResponse,
  HazardType,
  ReportSeverity,
} from "../types/api";
import {
  colorForHazardType,
  formatCoords,
  formatDateTime,
  labelForHazardType,
  labelForReportStatus,
  reportStatusBadgeClass,
} from "../utils/formatters";

const HAZARD_OPTIONS: { value: HazardType; label: string }[] = [
  { value: "dense_fog", label: "Dense Fog" },
  { value: "poor_visibility", label: "Poor Visibility" },
  { value: "road_blockage", label: "Road Blockage" },
  { value: "accident", label: "Accident" },
  { value: "waterlogging", label: "Waterlogging" },
  { value: "other_winter_hazard", label: "Other Winter Hazard" },
];

const SEVERITY_OPTIONS: { value: ReportSeverity; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "moderate", label: "Moderate" },
  { value: "high", label: "High" },
  { value: "severe", label: "Severe" },
];

const PAGE_SIZE = 10;

export function ReportsPage() {
  const { location, refreshReports: refreshGlobalReports, refreshIntelligence } = useDhundhguard();

  const [hazardType, setHazardType] = useState<HazardType>("dense_fog");
  const [severity, setSeverity] = useState<ReportSeverity>("moderate");
  const [locationLabel, setLocationLabel] = useState(location?.label ?? "");
  const [latInput, setLatInput] = useState(location ? String(location.latitude) : "");
  const [lonInput, setLonInput] = useState(location ? String(location.longitude) : "");
  const [description, setDescription] = useState("");
  const [reportedAtInput, setReportedAtInput] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const [filterCategory, setFilterCategory] = useState<HazardType | "">("");
  const [includeExpired, setIncludeExpired] = useState(false);
  const [nearbyOnly, setNearbyOnly] = useState(false);
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<HazardReportRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [summary, setSummary] = useState<HazardReportsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const cat = filterCategory || undefined;
      const listPromise =
        nearbyOnly && location
          ? fetchNearbyHazardReports({
              latitude: location.latitude,
              longitude: location.longitude,
              radiusKm: 25,
              category: cat,
              includeExpired,
              limit: PAGE_SIZE,
              offset,
            })
          : fetchHazardReports({
              category: cat,
              includeExpired,
              limit: PAGE_SIZE,
              offset,
            });
      const summaryPromise = fetchHazardReportsSummary(
        nearbyOnly && location
          ? { latitude: location.latitude, longitude: location.longitude, radiusKm: 25 }
          : {},
      );
      const [listRes, summaryRes] = await Promise.all([listPromise, summaryPromise]);
      setItems(listRes.data.reports);
      setTotal(listRes.data.total);
      setHasMore(listRes.data.has_more);
      setSummary(summaryRes.data);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Unable to load community reports.");
    } finally {
      setLoading(false);
    }
  }, [filterCategory, includeExpired, nearbyOnly, location, offset]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  function fillSelectedLocation() {
    if (!location) {
      return;
    }
    setLocationLabel(location.label);
    setLatInput(String(location.latitude));
    setLonInput(String(location.longitude));
    setSubmitError(null);
  }

  function fillBrowserLocation() {
    setGeoMessage(null);
    if (!navigator.geolocation) {
      setGeoMessage("Browser geolocation is unavailable.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatInput(pos.coords.latitude.toFixed(5));
        setLonInput(pos.coords.longitude.toFixed(5));
        if (!locationLabel.trim()) {
          setLocationLabel(
            `GPS (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`,
          );
        }
      },
      () => setGeoMessage("Unable to access browser GPS permission."),
      { timeout: 10000 },
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const lat = Number(latInput);
    const lon = Number(lonInput);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setSubmitError("Latitude must be a number between -90 and 90.");
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setSubmitError("Longitude must be a number between -180 and 180.");
      return;
    }
    if (description.trim().length < 5) {
      setSubmitError("Provide a short description of the hazard (at least 5 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const isoTime = reportedAtInput ? new Date(reportedAtInput).toISOString() : undefined;
      const created = await submitHazardReport({
        hazard_type: hazardType,
        severity,
        latitude: lat,
        longitude: lon,
        location_label: locationLabel.trim(),
        description: description.trim(),
        reported_at: isoTime,
      });

      const statusNote = created.data.is_duplicate
        ? "Saved and flagged as a likely duplicate (excluded from corroboration counts)."
        : `Saved as ${labelForReportStatus(created.data.status)}.`;
      setSubmitSuccess(`${labelForHazardType(created.data.hazard_type)} reported. ${statusNote}`);
      setDescription("");
      setOffset(0);
      await Promise.all([loadReports(), refreshGlobalReports()]);
      if (location) {
        void refreshIntelligence();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to submit hazard report.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">
          Community Reports
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
          Road Hazard Reporting & Reliability
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          No personal information is stored. Community reports expire automatically, detect
          duplicates, track independent corroboration, and remain separate from official weather
          observations.
        </p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Active Independent
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-white">
              {summary.active_independent_count}
            </p>
          </div>
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Corroborated</p>
            <p className="mt-1 font-mono text-xl font-semibold text-cyan-300">
              {summary.corroborated_count}
            </p>
          </div>
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Unverified</p>
            <p className="mt-1 font-mono text-xl font-semibold text-amber-300">
              {summary.unverified_count}
            </p>
          </div>
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Duplicates</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-300">
              {summary.duplicate_count}
            </p>
          </div>
          <div className="rounded-xl border border-navy-700 bg-navy-900 p-3.5">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Expired</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-500">
              {summary.expired_count}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-xl border border-navy-700 bg-navy-900 p-5 lg:col-span-2"
        >
          <h2 className="text-base font-semibold text-white">Submit a Hazard Report</h2>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Hazard Category</span>
              <select
                value={hazardType}
                onChange={(e) => setHazardType(e.target.value as HazardType)}
                className="mt-1 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                {HAZARD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-300">Severity</span>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as ReportSeverity)}
                className="mt-1 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                {SEVERITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">
              Location / Landmark (optional)
            </span>
            <input
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="e.g., NH-44 Karnal Bypass"
              className="mt-1 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </label>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {location && (
                <button
                  type="button"
                  onClick={fillSelectedLocation}
                  className="rounded-lg border border-navy-700 bg-navy-850 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/40"
                >
                  Use Selected Location
                </button>
              )}
              <button
                type="button"
                onClick={fillBrowserLocation}
                className="inline-flex items-center gap-1 rounded-lg border border-navy-700 bg-navy-850 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500"
              >
                <Crosshair className="h-3 w-3" />
                Use My GPS
              </button>
            </div>
            {geoMessage && <p className="text-xs text-amber-300">{geoMessage}</p>}
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                step="any"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                placeholder="Latitude"
                aria-label="Report latitude"
                className="rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <input
                type="number"
                step="any"
                value={lonInput}
                onChange={(e) => setLonInput(e.target.value)}
                placeholder="Longitude"
                aria-label="Report longitude"
                className="rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">
              Observed Timestamp (optional)
            </span>
            <input
              type="datetime-local"
              value={reportedAtInput}
              onChange={(e) => setReportedAtInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">Description</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe visibility distance, blockage, waterlogging, or winter hazard..."
              className="mt-1 w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </label>

          {submitError && (
            <p role="alert" className="text-xs text-rose-300">
              {submitError}
            </p>
          )}
          {submitSuccess && (
            <p className="flex items-start gap-1.5 text-xs text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{submitSuccess}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-navy-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {submitting ? "Submitting..." : "Submit Report"}
          </button>

          <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            Unverified reports are never presented as confirmed accidents or road closures.
          </p>
        </form>

        <section className="space-y-4 rounded-xl border border-navy-700 bg-navy-900 p-5 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">Submitted Reports ({total})</h2>
              <p className="text-xs text-slate-400">
                Storage backend:{" "}
                <span className="font-mono text-cyan-300">{summary?.storage ?? "—"}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadReports()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-navy-800 bg-navy-950 p-3 text-xs">
            <select
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value as HazardType | "");
                setOffset(0);
              }}
              aria-label="Filter by hazard category"
              className="rounded-lg border border-navy-700 bg-navy-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Categories</option>
              {HAZARD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={includeExpired}
                onChange={(e) => {
                  setIncludeExpired(e.target.checked);
                  setOffset(0);
                }}
                className="rounded border-navy-700 bg-navy-900 text-cyan-500"
              />
              Include expired
            </label>

            {location && (
              <label className="inline-flex items-center gap-1.5 text-slate-300">
                <input
                  type="checkbox"
                  checked={nearbyOnly}
                  onChange={(e) => {
                    setNearbyOnly(e.target.checked);
                    setOffset(0);
                  }}
                  className="rounded border-navy-700 bg-navy-900 text-cyan-500"
                />
                Within 25 km of selected location
              </label>
            )}
          </div>

          {listError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {listError}
            </div>
          )}

          {!loading && !listError && items.length === 0 && (
            <div className="rounded-xl border border-dashed border-navy-700 bg-navy-950/60 px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-300">No matching hazard reports</p>
              <p className="mt-1 text-xs text-slate-500">
                Submit a report or adjust category/expiration filters.
              </p>
            </div>
          )}

          {items.length > 0 && (
            <ul className="space-y-3">
              {items.map((report) => (
                <li
                  key={report.id}
                  className={`rounded-xl border bg-navy-950 p-4 ${
                    report.is_expired || report.is_duplicate
                      ? "border-navy-800 opacity-75"
                      : "border-navy-700"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: colorForHazardType(report.hazard_type) }}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-semibold text-white">
                        {labelForHazardType(report.hazard_type)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${reportStatusBadgeClass(report.status)}`}
                      >
                        {labelForReportStatus(report.status)}
                      </span>
                      <span className="rounded border border-navy-700 bg-navy-900 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-400">
                        {report.severity}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {formatDateTime(report.reported_at)} ({Math.round(report.age_minutes)}m ago)
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs font-medium text-cyan-300">
                    {report.location_label}{" "}
                    <span className="font-mono text-slate-500">
                      ({formatCoords(report.latitude, report.longitude)})
                      {report.distance_km !== null ? ` • ${report.distance_km.toFixed(1)} km` : ""}
                    </span>
                  </p>
                  <p className="mt-1.5 text-sm text-slate-200">{report.description}</p>
                  <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>{report.reliability_notice}</span>
                    <span className="font-mono text-cyan-300">
                      weight {report.reliability_weight.toFixed(2)}
                      {report.corroboration_count > 1
                        ? ` • ${report.corroboration_count} corroborated`
                        : ""}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          )}

          {(offset > 0 || hasMore) && (
            <div className="flex items-center justify-between border-t border-navy-800 pt-3 text-xs">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                className="inline-flex items-center gap-1 rounded-lg border border-navy-700 bg-navy-950 px-3 py-1.5 text-slate-200 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <span className="font-mono text-slate-400">
                Showing {offset + 1}–{offset + items.length} of {total}
              </span>
              <button
                type="button"
                disabled={!hasMore}
                onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                className="inline-flex items-center gap-1 rounded-lg border border-navy-700 bg-navy-950 px-3 py-1.5 text-slate-200 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
