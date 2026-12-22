import type {
  ConfidenceClassification,
  HazardSeverity,
  HazardType,
  ReportSeverity,
  ReportStatus,
  RiskCategory,
} from "../types/api";

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "Unavailable";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatHourLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVisibility(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) {
    return "Unavailable";
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatCoords(lat: number, lon: number): string {
  return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

export function labelForRisk(category: RiskCategory | HazardSeverity): string {
  switch (category) {
    case "low":
      return "Low";
    case "moderate":
      return "Moderate";
    case "elevated":
      return "Elevated";
    case "high":
      return "High";
    case "severe":
      return "Severe";
    case "insufficient_data":
      return "Insufficient Data";
  }
}

export function riskBadgeClass(category: RiskCategory | HazardSeverity | null | undefined): string {
  switch (category) {
    case "low":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-300";
    case "moderate":
      return "border-sky-400/35 bg-sky-500/10 text-sky-300";
    case "elevated":
      return "border-amber-400/35 bg-amber-500/10 text-amber-300";
    case "high":
      return "border-orange-400/35 bg-orange-500/10 text-orange-300";
    case "severe":
      return "border-rose-500/40 bg-rose-500/15 text-rose-300";
    default:
      return "border-slate-600 bg-slate-800/70 text-slate-300";
  }
}

export function confidenceBadgeClass(classification: ConfidenceClassification): string {
  switch (classification) {
    case "high":
      return "border-cyan-400/35 bg-cyan-500/10 text-cyan-300";
    case "moderate":
      return "border-sky-400/35 bg-sky-500/10 text-sky-300";
    case "low":
      return "border-amber-400/35 bg-amber-500/10 text-amber-300";
    case "insufficient":
      return "border-rose-500/35 bg-rose-500/10 text-rose-300";
  }
}

export function labelForHazardType(hazardType: HazardType): string {
  const labels: Record<HazardType, string> = {
    dense_fog: "Dense Fog",
    poor_visibility: "Poor Visibility",
    road_blockage: "Road Blockage",
    accident: "Accident",
    waterlogging: "Waterlogging",
    other_winter_hazard: "Other Winter Hazard",
  };
  return labels[hazardType];
}

export function colorForHazardType(hazardType: HazardType): string {
  const colors: Record<HazardType, string> = {
    dense_fog: "#94a3b8",
    poor_visibility: "#38bdf8",
    road_blockage: "#fb7185",
    accident: "#fb923c",
    waterlogging: "#60a5fa",
    other_winter_hazard: "#fbbf24",
  };
  return colors[hazardType];
}

export function labelForReportStatus(status: ReportStatus): string {
  switch (status) {
    case "corroborated":
      return "Corroborated (Unverified)";
    case "unverified":
      return "Unverified";
    case "duplicate":
      return "Duplicate";
    case "expired":
      return "Expired";
  }
}

export function reportStatusBadgeClass(status: ReportStatus): string {
  switch (status) {
    case "corroborated":
      return "border-cyan-400/40 bg-cyan-500/15 text-cyan-200";
    case "unverified":
      return "border-amber-400/35 bg-amber-500/10 text-amber-200";
    case "duplicate":
      return "border-slate-500/40 bg-slate-700/40 text-slate-300";
    case "expired":
      return "border-slate-700 bg-navy-900 text-slate-500";
  }
}

export function colorForReportSeverity(severity: ReportSeverity): string {
  switch (severity) {
    case "severe":
      return "#fb7185";
    case "high":
      return "#fb923c";
    case "moderate":
      return "#fbbf24";
    case "low":
      return "#38bdf8";
  }
}
