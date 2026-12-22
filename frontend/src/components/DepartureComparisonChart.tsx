import type { RiskCategory, RouteDepartureWindow } from "../types/api";
import { formatHourLabel, labelForRisk } from "../utils/formatters";

interface DepartureComparisonChartProps {
  windows: RouteDepartureWindow[];
  selectedTime: string | null;
  onSelectWindow: (departureTime: string) => void;
}

function barColor(category: RiskCategory): string {
  switch (category) {
    case "low":
      return "bg-emerald-400/90";
    case "moderate":
      return "bg-sky-400/90";
    case "elevated":
      return "bg-amber-400/90";
    case "high":
      return "bg-orange-400/90";
    case "severe":
      return "bg-rose-400/90";
    case "insufficient_data":
      return "bg-slate-600/80";
  }
}

export function DepartureComparisonChart({
  windows,
  selectedTime,
  onSelectWindow,
}: DepartureComparisonChartProps) {
  if (windows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-navy-700 bg-navy-950/60 p-6 text-center text-sm text-slate-400">
        No departure windows available to chart.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-navy-700 bg-navy-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Departure Window Comparison</h3>
          <p className="text-xs text-slate-400">
            Bars show estimated route risk (0–100). Cyan diamond markers show data confidence
            (0–100). Click any bar to inspect details.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
            Low
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
            Elevated
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />
            Severe
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rotate-45 bg-cyan-300" />
            Confidence
          </span>
        </div>
      </div>

      <div
        className="mt-6 overflow-x-auto pb-2"
        role="group"
        aria-label="Departure windows risk and confidence chart"
      >
        <div className="flex min-w-[540px] items-end gap-3 px-1">
          {windows.map((win) => {
            const isSelected = selectedTime === win.departure_time;
            const riskHeight = win.risk_score !== null ? Math.max(8, Math.min(100, win.risk_score)) : 20;
            const confBottom = Math.max(4, Math.min(96, win.confidence_score));

            return (
              <button
                key={win.departure_time}
                type="button"
                onClick={() => onSelectWindow(win.departure_time)}
                className={`group flex flex-1 flex-col items-center rounded-lg border px-2 py-2.5 transition focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                  win.is_recommended
                    ? "border-cyan-400/60 bg-cyan-500/10"
                    : isSelected
                      ? "border-sky-400/50 bg-navy-850"
                      : "border-navy-800 bg-navy-950/60 hover:border-navy-600"
                }`}
                aria-pressed={isSelected}
              >
                <span className="mb-1.5 font-mono text-[11px] font-semibold text-white">
                  {win.risk_score !== null ? win.risk_score.toFixed(0) : "—"}
                </span>

                <div className="relative flex h-36 w-full max-w-[44px] items-end justify-center rounded bg-navy-900/90">
                  {/* Horizontal midpoint gridline */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-navy-700/80"
                    aria-hidden="true"
                  />

                  <div
                    className={`w-7 rounded-t transition-all ${barColor(win.risk_category)} ${
                      win.risk_score === null ? "opacity-50" : "group-hover:brightness-110"
                    }`}
                    style={{ height: `${riskHeight}%` }}
                    title={`Risk: ${win.risk_score?.toFixed(1) ?? "Insufficient"} (${labelForRisk(win.risk_category)})`}
                  />

                  {/* Independent confidence marker */}
                  <span
                    className="pointer-events-none absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rotate-45 border border-navy-950 bg-cyan-300 shadow"
                    style={{ bottom: `${confBottom}%` }}
                    title={`Confidence: ${win.confidence_score.toFixed(0)}/100`}
                  />
                </div>

                <span className="mt-2 text-center text-[11px] font-medium text-slate-200">
                  {formatHourLabel(win.departure_time)}
                </span>
                <span className="font-mono text-[10px] text-cyan-300">
                  conf {win.confidence_score.toFixed(0)}%
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  cov {Math.round(win.forecast_coverage * 100)}%
                </span>
                {win.is_recommended && (
                  <span className="mt-1 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-cyan-200">
                    Recommended
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
