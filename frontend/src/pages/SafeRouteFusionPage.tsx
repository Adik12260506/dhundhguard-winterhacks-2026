import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudFog,
  Compass,
  Crosshair,
  Info,
  Layers,
  RefreshCw,
  ShieldAlert,
  Wind,
} from "lucide-react";
import { Link } from "react-router-dom";

import { useDhundhguard } from "../context/DhundhguardContext";
import {
  confidenceBadgeClass,
  formatDateTime,
  labelForRisk,
  riskBadgeClass,
} from "../utils/formatters";
import {
  fuseEnvironmentalEvidence,
  type EvidenceQuality,
  type FusionSourceId,
  type SourceAgreementStatus,
} from "../utils/safeRouteFusion";

const SOURCE_ICONS: Record<FusionSourceId, typeof CloudFog> = {
  weather_api: CloudFog,
  air_quality_api: Wind,
  camera_analysis: Camera,
  gps: Crosshair,
  community_reports: Compass,
};

function qualityBadgeClass(quality: EvidenceQuality): string {
  switch (quality) {
    case "strong":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-300";
    case "moderate":
      return "border-cyan-400/35 bg-cyan-500/10 text-cyan-200";
    case "weak":
      return "border-amber-400/35 bg-amber-500/10 text-amber-200";
    case "inconclusive":
      return "border-orange-400/35 bg-orange-500/10 text-orange-200";
    case "unavailable":
      return "border-slate-700 bg-navy-900 text-slate-400";
  }
}

function agreementBadge(status: SourceAgreementStatus): { label: string; cls: string } {
  switch (status) {
    case "agree":
      return {
        label: "Sources Agree",
        cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
      };
    case "partial_disagreement":
      return {
        label: "Partial Disagreement",
        cls: "border-amber-400/35 bg-amber-500/10 text-amber-200",
      };
    case "conflict":
      return {
        label: "Source Conflict Detected",
        cls: "border-rose-500/40 bg-rose-500/15 text-rose-200",
      };
    case "insufficient_comparison":
      return {
        label: "Single / Limited Source",
        cls: "border-slate-600 bg-navy-850 text-slate-300",
      };
  }
}

export function SafeRouteFusionPage() {
  const {
    location,
    weather,
    error: weatherError,
    nearbyReports,
    nearbyReportsError,
    fogVisionResult,
    loading,
    refreshIntelligence,
    refreshReports,
  } = useDhundhguard();

  const [whyOpen, setWhyOpen] = useState(false);

  const fusion = useMemo(
    () =>
      fuseEnvironmentalEvidence({
        location,
        weather,
        weatherError,
        nearbyReports,
        reportsError: nearbyReportsError,
        cameraAnalysis: fogVisionResult,
      }),
    [location, weather, weatherError, nearbyReports, nearbyReportsError, fogVisionResult],
  );

  const agreement = agreementBadge(fusion.evidenceConfidence.sourceAgreement);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">
            SAFEROUTE FUSION
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
            Multi-Source Environmental Intelligence
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Rule-based fusion combining weather, air quality, on-device camera analysis, GPS
            accuracy, and unverified community reports into two separate outputs: environmental risk
            and evidence confidence.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void refreshIntelligence();
            void refreshReports();
          }}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-navy-700 bg-navy-900 px-3.5 py-2 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Sources
        </button>
      </div>

      {/* Primary Two-Output Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-navy-700 bg-navy-900 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                A. Environmental Risk (Rule-Based Index)
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  data-testid="fusion-risk-index"
                  className="font-mono text-4xl font-bold tabular-nums text-white"
                >
                  {fusion.environmentalRisk.index !== null
                    ? fusion.environmentalRisk.index.toFixed(1)
                    : "—"}
                </span>
                <span className="font-mono text-sm text-slate-400">/ 100</span>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeClass(fusion.environmentalRisk.level)}`}
            >
              {labelForRisk(fusion.environmentalRisk.level)}
            </span>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            {fusion.environmentalRisk.explanation}
          </p>
          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-200">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            {fusion.neverSafeNotice}
          </p>
        </section>

        <section className="rounded-xl border border-navy-700 bg-navy-900 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                B. Evidence Confidence (Data Quality Index)
              </p>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  data-testid="fusion-confidence-index"
                  className="font-mono text-4xl font-bold tabular-nums text-cyan-300"
                >
                  {fusion.evidenceConfidence.index.toFixed(1)}
                </span>
                <span className="font-mono text-sm text-slate-400">/ 100</span>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${confidenceBadgeClass(fusion.evidenceConfidence.level)}`}
              >
                {fusion.evidenceConfidence.level}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${agreement.cls}`}>
                {agreement.label}
              </span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-300">
            <span>{fusion.evidenceConfidence.availabilitySummary}</span>
            <span>{fusion.evidenceConfidence.freshnessSummary}</span>
            <span className="col-span-2 text-slate-400">
              GPS: {fusion.evidenceConfidence.gpsQuality}
            </span>
            <span className="col-span-2 text-slate-400">
              Camera: {fusion.evidenceConfidence.cameraSuitability}
            </span>
          </div>
        </section>
      </div>

      {/* Agreements / Conflicts */}
      {(fusion.evidenceConfidence.disagreements.length > 0 ||
        fusion.evidenceConfidence.agreements.length > 0) && (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {fusion.evidenceConfidence.agreements.length > 0 && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Cross-Source Agreements
              </h2>
              <ul className="mt-2 space-y-1.5 text-xs text-emerald-100">
                {fusion.evidenceConfidence.agreements.map((msg) => (
                  <li key={msg} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{msg}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {fusion.evidenceConfidence.disagreements.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4"
            >
              <h2 className="text-xs font-semibold uppercase tracking-wider text-rose-200">
                Source Disagreements & Conflicts
              </h2>
              <ul className="mt-2 space-y-1.5 text-xs text-rose-100">
                {fusion.evidenceConfidence.disagreements.map((msg) => (
                  <li key={msg} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                    <span>{msg}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Individual Evidence Cards */}
      <section aria-labelledby="fusion-sources-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="fusion-sources-heading" className="flex items-center gap-2 text-lg font-semibold text-white">
            <Layers className="h-4 w-4 text-cyan-400" />
            Independent Evidence Sources
          </h2>
          <div className="flex flex-wrap gap-3 text-xs">
            <Link to="/dashboard" className="text-cyan-300 hover:text-cyan-200">
              Select location / open FogVision
            </Link>
            <Link to="/reports" className="text-cyan-300 hover:text-cyan-200">
              Manage reports
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(Object.values(fusion.sources)).map((src) => {
            const Icon = SOURCE_ICONS[src.id];
            return (
              <article
                key={src.id}
                className="flex flex-col rounded-xl border border-navy-700 bg-navy-900 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-white">{src.label}</h3>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${qualityBadgeClass(src.quality)}`}
                  >
                    {src.quality}
                  </span>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-300">{src.summary}</p>

                {src.issues.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[11px] text-amber-200">
                    {src.issues.map((issue) => (
                      <li key={issue}>• {issue}</li>
                    ))}
                  </ul>
                )}

                <div className="mt-auto border-t border-navy-800 pt-2.5 text-[11px] font-mono text-slate-400">
                  <div className="flex justify-between gap-2">
                    <span>Freshness: {src.freshness}</span>
                    <span>Status: {src.availability}</span>
                  </div>
                  <div className="mt-0.5 truncate text-slate-500">
                    Timestamp: {formatDateTime(src.timestamp)}
                    {src.ageMinutes !== null ? ` (${Math.round(src.ageMinutes)}m ago)` : ""}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Risk Domains + Precautions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-navy-700 bg-navy-900 p-5 space-y-3">
          <h2 className="text-base font-semibold text-white">Risk Sub-Domains</h2>
          <div className="space-y-2.5">
            {fusion.environmentalRisk.domains.map((dom) => (
              <div
                key={dom.domain}
                className="rounded-lg border border-navy-800 bg-navy-950 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{dom.label}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${riskBadgeClass(dom.level)}`}
                  >
                    {dom.index !== null ? `${dom.index.toFixed(0)}/100 • ` : ""}
                    {labelForRisk(dom.level)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{dom.explanation}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-navy-700 bg-navy-900 p-5 space-y-3">
          <h2 className="text-base font-semibold text-white">Recommended Precautions</h2>
          <ul className="space-y-2">
            {fusion.precautions.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2 rounded-lg border border-navy-800 bg-navy-950 p-3 text-xs text-slate-200"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
            {fusion.methodologyNotice}
          </p>
        </section>
      </div>

      {/* Expandable "Why this result?" section */}
      <section className="rounded-xl border border-navy-700 bg-navy-900">
        <button
          type="button"
          onClick={() => setWhyOpen((open) => !open)}
          aria-expanded={whyOpen}
          className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold text-white hover:bg-navy-850/60"
        >
          <span>Why this result?</span>
          {whyOpen ? (
            <ChevronUp className="h-4 w-4 text-cyan-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-cyan-400" />
          )}
        </button>

        {whyOpen && (
          <div className="space-y-3 border-t border-navy-800 px-5 py-4 text-xs text-slate-300">
            <ul className="list-disc space-y-1.5 pl-4">
              {fusion.whyThisResult.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {fusion.evidenceConfidence.reducedConfidenceReasons.length > 0 && (
              <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-3 text-amber-100">
                <p className="font-semibold text-amber-200">Reasons for reduced confidence</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {fusion.evidenceConfidence.reducedConfidenceReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="font-mono text-[11px] text-slate-500">
              Generated at {formatDateTime(fusion.generatedAt)}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
