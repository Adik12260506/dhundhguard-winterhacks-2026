import { AlertTriangle, CheckCircle2, Info, RefreshCw, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";

import { useDhundhguard } from "../context/DhundhguardContext";
import {
  confidenceBadgeClass,
  formatCoords,
  labelForRisk,
  riskBadgeClass,
} from "../utils/formatters";

export function RiskDetailsPage() {
  const { location, assessment, loading, error, refreshIntelligence } = useDhundhguard();

  if (!location) {
    return (
      <div className="rounded-xl border border-dashed border-navy-700 bg-navy-900 px-6 py-12 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-cyan-400/70" />
        <h1 className="mt-3 text-xl font-semibold text-white">Select a location first</h1>
        <p className="mt-2 text-sm text-slate-400">
          Choose a location on the dashboard or map to inspect detailed risk factors and confidence.
        </p>
        <Link
          to="/dashboard"
          className="mt-5 inline-flex items-center rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-cyan-400"
        >
          Go to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">Risk Details</p>
          <h1 className="mt-1 text-2xl font-semibold text-white sm:text-3xl">
            Factor Breakdown & Data Confidence
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {location.label} •{" "}
            <span className="font-mono text-cyan-300">
              {formatCoords(location.latitude, location.longitude)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshIntelligence()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3.5 py-2 text-xs font-medium text-cyan-300 hover:border-cyan-500/40 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-evaluate
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {assessment && (
        <>
          <section className="rounded-xl border border-navy-700 bg-navy-900 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Overall Heuristic Risk
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-5xl font-bold tabular-nums text-white">
                    {assessment.risk.score !== null ? assessment.risk.score.toFixed(1) : "—"}
                  </span>
                  <span className="font-mono text-sm text-slate-400">/ 100</span>
                </div>
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeClass(assessment.risk.category)}`}
                >
                  {labelForRisk(assessment.risk.category)}
                </span>
                <span className="font-mono text-xs text-slate-400">
                  Factor weight coverage:{" "}
                  {Math.round(assessment.risk.evaluated_factor_coverage * 100)}%
                </span>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-200">
              {assessment.risk.explanation}
            </p>
            <p className="mt-3 flex items-start gap-2 rounded-lg border border-navy-800 bg-navy-950 p-3 text-xs text-slate-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
              {assessment.risk.disclaimer}
            </p>
          </section>

          <section aria-labelledby="factors-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="factors-heading" className="text-lg font-semibold text-white">
                Contributing Factors
              </h2>
              <span className="text-xs text-slate-400">
                Visibility and Air Quality are evaluated independently
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {assessment.risk.factors.map((factor) => (
                <article
                  key={factor.hazard_domain}
                  className="rounded-xl border border-navy-700 bg-navy-900 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">{factor.name}</h3>
                      <p className="mt-0.5 font-mono text-xs text-slate-400">
                        {factor.value !== null ? `${factor.value} ${factor.unit ?? ""}` : "Unavailable"}
                        {" • "}weight {Math.round(factor.weight * 100)}%
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${riskBadgeClass(factor.severity)}`}
                    >
                      {factor.status === "evaluated" && factor.severity
                        ? labelForRisk(factor.severity)
                        : factor.status === "missing"
                          ? "Missing"
                          : "Not Available"}
                    </span>
                  </div>

                  {factor.raw_score !== null && (
                    <div className="mt-3">
                      <div className="flex justify-between font-mono text-[11px] text-slate-400">
                        <span>Domain score: {factor.raw_score.toFixed(1)}/100</span>
                        <span>
                          Contribution: {factor.weighted_contribution?.toFixed(2) ?? "—"} pts
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-navy-800">
                        <div
                          className="h-full rounded-full bg-cyan-400"
                          style={{ width: `${Math.min(100, Math.max(0, factor.raw_score))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <p className="mt-3 text-xs leading-relaxed text-slate-300">{factor.explanation}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-navy-700 bg-navy-900 p-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <ShieldAlert className="h-4 w-4 text-cyan-400" />
                Recommended Precautions
              </h2>
              <ul className="mt-4 space-y-2.5">
                {assessment.risk.precautions.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 rounded-lg border border-navy-800 bg-navy-950 p-3 text-sm text-slate-200"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-navy-700 bg-navy-900 p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">Data Confidence Breakdown</h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${confidenceBadgeClass(assessment.confidence.classification)}`}
                >
                  {assessment.confidence.score.toFixed(1)} • {assessment.confidence.classification}
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {assessment.confidence.checks.map((check) => (
                  <div
                    key={check.name}
                    className="rounded-lg border border-navy-800 bg-navy-950 p-3"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white">{check.name}</span>
                      <span className="font-mono text-cyan-300">
                        {check.score.toFixed(0)}/100
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">{check.detail}</p>
                  </div>
                ))}
              </div>

              {assessment.confidence.reasons_for_reduced_confidence.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-100">
                  <p className="font-semibold text-amber-200">Reasons for reduced confidence</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {assessment.confidence.reasons_for_reduced_confidence.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="mt-3 text-xs text-slate-400">{assessment.confidence.safety_notice}</p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
