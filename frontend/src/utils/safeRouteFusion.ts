/**
 * SAFEROUTE FUSION — Transparent, rule-based multi-source environmental evidence fusion.
 *
 * Non-negotiable invariants:
 * - Never treats missing data as zero-risk.
 * - Never treats a blurry/dark/overexposed camera image as evidence of fog.
 * - Never lets a camera heuristic silently override an official weather observation.
 * - Never presents a community report as a verified incident.
 * - Never claims a route is safe.
 * - Uses deterministic configurable rules — no fake AI or unsupported probabilities.
 */

import type {
  ConfidenceClassification,
  HazardReportRecord,
  RiskCategory,
  SelectedLocation,
  WeatherIntelligenceResponse,
} from "../types/api";
import type { FogVisionAnalysisResult } from "./fogVisionAnalysis";

export type FusionSourceId =
  | "weather_api"
  | "air_quality_api"
  | "camera_analysis"
  | "gps"
  | "community_reports";

export type EvidenceFreshness = "fresh" | "aging" | "stale" | "missing";
export type EvidenceAvailability = "available" | "partial" | "unavailable";
export type EvidenceQuality = "strong" | "moderate" | "weak" | "inconclusive" | "unavailable";
export type SourceAgreementStatus =
  | "agree"
  | "partial_disagreement"
  | "conflict"
  | "insufficient_comparison";

export interface FusionRulesConfig {
  freshMinutes: number;
  agingMinutes: number;
  cameraFreshMinutes: number;
  gpsHighAccuracyMeters: number;
  gpsModerateAccuracyMeters: number;
  gpsCoarseAccuracyMeters: number;
  fogWeight: number;
  airQualityWeight: number;
  precipitationWeight: number;
  communityWeight: number;
  reducedVisibilityMeters: number;
  denseFogMeters: number;
  cameraElevatedHazeIndex: number;
  poorEaqiThreshold: number;
  moderateEaqiThreshold: number;
}

export const DEFAULT_FUSION_RULES: FusionRulesConfig = {
  freshMinutes: 60,
  agingMinutes: 180,
  cameraFreshMinutes: 30,
  gpsHighAccuracyMeters: 100,
  gpsModerateAccuracyMeters: 250,
  gpsCoarseAccuracyMeters: 1000,
  fogWeight: 0.4,
  airQualityWeight: 0.2,
  precipitationWeight: 0.2,
  communityWeight: 0.2,
  reducedVisibilityMeters: 2000,
  denseFogMeters: 300,
  cameraElevatedHazeIndex: 48,
  poorEaqiThreshold: 80,
  moderateEaqiThreshold: 40,
};

export interface EvidenceSourceAssessment {
  id: FusionSourceId;
  label: string;
  timestamp: string | null;
  ageMinutes: number | null;
  freshness: EvidenceFreshness;
  availability: EvidenceAvailability;
  quality: EvidenceQuality;
  summary: string;
  issues: string[];
}

export interface RiskDomainResult {
  domain: "fog" | "air_quality" | "precipitation" | "community_hazards";
  label: string;
  status: "evaluated" | "unavailable";
  index: number | null; // 0..100 rule-based index (NOT a probability)
  level: RiskCategory;
  weight: number;
  sourceNote: string;
  explanation: string;
}

export interface SafeRouteFusionInput {
  location: SelectedLocation | null;
  weather: WeatherIntelligenceResponse | null;
  weatherError?: string | null;
  nearbyReports: HazardReportRecord[];
  reportsError?: string | null;
  cameraAnalysis: FogVisionAnalysisResult | null;
  now?: Date;
  rules?: FusionRulesConfig;
}

export interface SafeRouteFusionResult {
  generatedAt: string;
  sources: Record<FusionSourceId, EvidenceSourceAssessment>;
  environmentalRisk: {
    index: number | null; // 0..100 deterministic composite index
    level: RiskCategory;
    coverage: number; // fraction 0..1 of configured domain weight evaluated
    domains: RiskDomainResult[];
    explanation: string;
  };
  evidenceConfidence: {
    index: number; // 0..100 quality index
    level: ConfidenceClassification;
    availabilitySummary: string;
    freshnessSummary: string;
    cameraSuitability: string;
    gpsQuality: string;
    sourceAgreement: SourceAgreementStatus;
    agreements: string[];
    disagreements: string[];
    reducedConfidenceReasons: string[];
  };
  precautions: string[];
  whyThisResult: string[];
  neverSafeNotice: string;
  methodologyNotice: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function ageInMinutes(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return round1(Math.max(0, (now.getTime() - parsed.getTime()) / 60_000));
}

function classifyFreshness(ageMin: number | null, freshLimit: number, agingLimit: number): EvidenceFreshness {
  if (ageMin === null) return "missing";
  if (ageMin <= freshLimit) return "fresh";
  if (ageMin <= agingLimit) return "aging";
  return "stale";
}

function classifyRiskLevel(index: number): RiskCategory {
  if (index >= 80) return "severe";
  if (index >= 60) return "high";
  if (index >= 40) return "elevated";
  if (index >= 20) return "moderate";
  return "low";
}

function classifyConfidenceLevel(index: number): ConfidenceClassification {
  if (index >= 80) return "high";
  if (index >= 60) return "moderate";
  if (index >= 35) return "low";
  return "insufficient";
}

export function fuseEnvironmentalEvidence(input: SafeRouteFusionInput): SafeRouteFusionResult {
  const now = input.now ?? new Date();
  const rules = input.rules ?? DEFAULT_FUSION_RULES;

  const why: string[] = [];
  const agreements: string[] = [];
  const disagreements: string[] = [];
  const reducedReasons: string[] = [];
  const precautions: string[] = [];

  // ---------------------------------------------------------------------------
  // 1. Evaluate Source: Weather API
  // ---------------------------------------------------------------------------
  const wx = input.weather?.weather ?? null;
  const wxSource = input.weather?.sources?.weather;
  const wxTs = wx?.observation_time ?? wxSource?.observation_time ?? null;
  const wxAge = ageInMinutes(wxTs, now);
  const wxFreshness = classifyFreshness(wxAge, rules.freshMinutes, rules.agingMinutes);
  const wxIssues: string[] = [];
  let wxAvailability: EvidenceAvailability = "unavailable";
  let wxQuality: EvidenceQuality = "unavailable";
  let wxSummary = "No live weather observations available.";

  if (input.weatherError) {
    wxIssues.push(`Weather API request failed: ${input.weatherError}`);
  } else if (wxSource?.status === "error") {
    wxIssues.push(`Weather provider error: ${wxSource.error_message ?? "Unavailable"}`);
  }

  if (wx) {
    const presentCount = [
      wx.visibility_m,
      wx.temperature_c,
      wx.relative_humidity_pct,
      wx.wind_speed_kmh,
      wx.precipitation_mm,
    ].filter((v) => v !== null && v !== undefined).length;

    if (presentCount === 5) {
      wxAvailability = "available";
    } else if (presentCount > 0) {
      wxAvailability = "partial";
    }

    if (wx.visibility_m === null || wx.visibility_m === undefined) {
      wxIssues.push("Official visibility measurement is missing (never assumed clear).");
    }
    if (wxFreshness === "aging") {
      wxIssues.push(`Weather observation is ${Math.round(wxAge ?? 0)} min old.`);
    } else if (wxFreshness === "stale") {
      wxIssues.push(`Weather observation is stale (${Math.round(wxAge ?? 0)} min old).`);
    }

    if (wxAvailability === "available" && wxFreshness === "fresh") {
      wxQuality = "strong";
    } else if (wxAvailability !== "unavailable" && wxFreshness !== "stale") {
      wxQuality = "moderate";
    } else {
      wxQuality = "weak";
    }

    const visLabel =
      wx.visibility_m !== null && wx.visibility_m !== undefined
        ? `${(wx.visibility_m / 1000).toFixed(1)} km`
        : "missing";
    wxSummary = `Visibility: ${visLabel}, Temp: ${wx.temperature_c ?? "—"} °C, Wind: ${wx.wind_speed_kmh ?? "—"} km/h, Precip: ${wx.precipitation_mm ?? "—"} mm.`;
  } else {
    reducedReasons.push("Official weather observations are unavailable.");
  }

  // ---------------------------------------------------------------------------
  // 2. Evaluate Source: Air Quality API
  // ---------------------------------------------------------------------------
  const aq = input.weather?.air_quality ?? null;
  const aqSource = input.weather?.sources?.air_quality;
  const aqTs = aq?.observation_time ?? aqSource?.observation_time ?? null;
  const aqAge = ageInMinutes(aqTs, now);
  const aqFreshness = classifyFreshness(aqAge, rules.freshMinutes, rules.agingMinutes);
  const aqIssues: string[] = [];
  let aqAvailability: EvidenceAvailability = "unavailable";
  let aqQuality: EvidenceQuality = "unavailable";
  let aqSummary = "No air quality readings available.";

  if (aqSource?.status === "error") {
    aqIssues.push(`Air quality provider error: ${aqSource.error_message ?? "Unavailable"}`);
  }

  if (aq) {
    const present = [aq.pm2_5, aq.pm10, aq.european_aqi, aq.us_aqi].filter(
      (v) => v !== null && v !== undefined,
    ).length;
    aqAvailability = present >= 3 ? "available" : present > 0 ? "partial" : "unavailable";
    if (aqFreshness === "aging" || aqFreshness === "stale") {
      aqIssues.push(`Air quality reading is ${Math.round(aqAge ?? 0)} min old (${aqFreshness}).`);
    }
    aqQuality =
      aqAvailability === "available" && aqFreshness === "fresh"
        ? "strong"
        : aqAvailability !== "unavailable" && aqFreshness !== "stale"
          ? "moderate"
          : "weak";
    aqSummary = `EAQI: ${aq.european_aqi ?? "—"}, PM2.5: ${aq.pm2_5 ?? "—"} μg/m³, PM10: ${aq.pm10 ?? "—"} μg/m³.`;
  } else {
    reducedReasons.push("Air quality API readings are unavailable.");
  }

  // ---------------------------------------------------------------------------
  // 3. Evaluate Source: Camera Analysis (FogVision)
  // ---------------------------------------------------------------------------
  const cam = input.cameraAnalysis;
  const camTs = cam?.analyzedAt ?? null;
  const camAge = ageInMinutes(camTs, now);
  const camFreshness = classifyFreshness(camAge, rules.cameraFreshMinutes, rules.freshMinutes);
  const camIssues: string[] = [];
  let camAvailability: EvidenceAvailability = "unavailable";
  let camQuality: EvidenceQuality = "unavailable";
  let camSuitability = "No camera frame analyzed.";
  let camSummary = "No FogVision image has been analyzed in this session.";

  if (cam) {
    if (cam.status === "inconclusive") {
      camAvailability = "partial";
      camQuality = "inconclusive";
      camSuitability = `Unsuitable / inconclusive (${cam.inconclusiveReason ?? "poor image quality"}).`;
      camSummary = "Captured image was inconclusive and is excluded as fog evidence.";
      camIssues.push(
        cam.inconclusiveReason ??
          "Image quality was insufficient; blurry, dark, or overexposed frames are never treated as fog.",
      );
      why.push(
        "Camera frame was marked inconclusive (blurry, dark, or overexposed) and strictly excluded from fog risk.",
      );
      reducedReasons.push("Camera image was unsuitable for reliable visual haze analysis.");
    } else {
      camAvailability = "available";
      if (camFreshness === "stale" || camFreshness === "aging") {
        camIssues.push(`Camera capture is ${Math.round(camAge ?? 0)} min old.`);
      }
      if (cam.imageQuality === "good" && camFreshness === "fresh") {
        camQuality = "moderate"; // Heuristic camera analysis never earns "strong" vs official sensors
      } else {
        camQuality = "weak";
      }
      camSuitability = `Suitable heuristic input (image quality: ${cam.imageQuality}, analysis confidence: ${cam.analysisConfidence.toFixed(0)}/100).`;
      camSummary = `Heuristic visual haze index: ${cam.hazeIndicator?.toFixed(1) ?? "—"}/100 (${cam.hazeClassification?.replace("_", " ") ?? "—"}). Not a scientifically validated fog detector.`;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Evaluate Source: GPS / Location Accuracy (LiveSense)
  // ---------------------------------------------------------------------------
  const loc = input.location;
  const isGps = loc?.source === "geolocation";
  const gpsTs = isGps ? (loc.timestamp ?? null) : null;
  const gpsAge = ageInMinutes(gpsTs, now);
  const gpsFreshness = isGps
    ? classifyFreshness(gpsAge, 15, 60)
    : loc
      ? "fresh"
      : "missing";
  const gpsIssues: string[] = [];
  let gpsAvailability: EvidenceAvailability = "unavailable";
  let gpsQuality: EvidenceQuality = "unavailable";
  let gpsQualityLabel = "No location selected.";
  let gpsSummary = "No coordinates selected yet.";

  if (loc) {
    gpsAvailability = "available";
    if (isGps) {
      const acc = loc.accuracyMeters;
      if (acc === undefined) {
        gpsQuality = "moderate";
        gpsQualityLabel = "GPS fix active (accuracy metadata unavailable).";
        gpsIssues.push("Browser did not report GPS accuracy radius.");
      } else if (acc <= rules.gpsHighAccuracyMeters) {
        gpsQuality = "strong";
        gpsQualityLabel = `High GPS accuracy (±${acc} m estimate).`;
      } else if (acc <= rules.gpsModerateAccuracyMeters) {
        gpsQuality = "moderate";
        gpsQualityLabel = `Moderate GPS accuracy (±${acc} m estimate).`;
      } else if (acc <= rules.gpsCoarseAccuracyMeters) {
        gpsQuality = "weak";
        gpsQualityLabel = `Coarse GPS accuracy (±${acc} m estimate).`;
        gpsIssues.push(`GPS accuracy is coarse (±${acc} m); local road conditions may vary.`);
        reducedReasons.push(`GPS accuracy is coarse (±${acc} m).`);
      } else {
        gpsQuality = "weak";
        gpsQualityLabel = `Very coarse GPS accuracy (±${acc} m estimate).`;
        gpsIssues.push(
          `GPS accuracy is very coarse (±${acc} m); verify location manually if needed.`,
        );
        reducedReasons.push(`GPS accuracy is very coarse (±${acc} m).`);
      }
      if (gpsFreshness === "stale" || gpsFreshness === "aging") {
        gpsIssues.push(`GPS fix is ${Math.round(gpsAge ?? 0)} min old.`);
      }
      gpsSummary = `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)} • ±${acc ?? "—"} m (in-memory only).`;
    } else {
      gpsQuality = "moderate";
      gpsQualityLabel = `Non-GPS location (${loc.source}); no device accuracy radius.`;
      gpsSummary = `${loc.label} (${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}).`;
    }
  } else {
    reducedReasons.push("No location coordinates are selected.");
  }

  // ---------------------------------------------------------------------------
  // 5. Evaluate Source: Community Hazard Reports (Unverified)
  // ---------------------------------------------------------------------------
  const activeIndependent = input.nearbyReports.filter((r) => !r.is_expired && !r.is_duplicate);
  const corroboratedReports = activeIndependent.filter((r) => r.status === "corroborated");
  const expiredCount = input.nearbyReports.filter((r) => r.is_expired).length;
  const duplicateCount = input.nearbyReports.filter((r) => r.is_duplicate).length;
  const newestReportTs =
    activeIndependent.length > 0
      ? activeIndependent
          .map((r) => r.reported_at)
          .sort()
          .at(-1) ?? null
      : null;
  const repAge = ageInMinutes(newestReportTs, now);
  const repFreshness = classifyFreshness(repAge, rules.freshMinutes, rules.agingMinutes);
  const repIssues: string[] = [];
  let repAvailability: EvidenceAvailability = "unavailable";
  let repQuality: EvidenceQuality = "unavailable";
  let repSummary = "No active independent community hazard reports nearby.";

  if (input.reportsError) {
    repIssues.push(`Community reports fetch failed: ${input.reportsError}`);
    reducedReasons.push("Community hazard reports service could not be reached.");
  } else if (activeIndependent.length > 0) {
    repAvailability = "available";
    repQuality = corroboratedReports.length > 0 && repFreshness === "fresh" ? "moderate" : "weak";
    repSummary = `${activeIndependent.length} unverified active report(s) (${corroboratedReports.length} corroborated; none confirmed by authorities).`;
    if (repFreshness === "stale" || repFreshness === "aging") {
      repIssues.push(`Most recent active report is ${Math.round(repAge ?? 0)} min old.`);
    }
    if (expiredCount > 0) {
      repIssues.push(`${expiredCount} expired report(s) excluded from risk.`);
    }
    if (duplicateCount > 0) {
      repIssues.push(`${duplicateCount} duplicate report(s) excluded from corroboration.`);
    }
  } else {
    if (expiredCount > 0) {
      repIssues.push(`${expiredCount} expired report(s) excluded — no current reports active.`);
    }
    reducedReasons.push("No active community hazard reports corroborate local road conditions.");
  }

  // ---------------------------------------------------------------------------
  // 6. Source Agreement / Disagreement Analysis
  // ---------------------------------------------------------------------------
  const officialVisM = wx?.visibility_m ?? null;
  const weatherSaysReduced = officialVisM !== null && officialVisM <= rules.reducedVisibilityMeters;
  const cameraSuitable = cam !== null && cam.status === "analyzed" && camFreshness !== "stale";
  const cameraSaysHaze = cameraSuitable && (cam.hazeIndicator ?? 0) >= rules.cameraElevatedHazeIndex;
  const fogReportsActive = activeIndependent.filter(
    (r) => r.hazard_type === "dense_fog" || r.hazard_type === "poor_visibility",
  );

  if (officialVisM !== null && cameraSuitable) {
    if (weatherSaysReduced === cameraSaysHaze) {
      agreements.push(
        weatherSaysReduced
          ? "Official weather visibility and FogVision camera analysis both indicate reduced clarity."
          : "Official weather visibility and FogVision camera analysis both show relatively lower haze indicators.",
      );
    } else if (!weatherSaysReduced && cameraSaysHaze) {
      disagreements.push(
        "CONFLICT: Official weather visibility appears clear, while FogVision detected elevated visual haze/low contrast. Camera heuristic does NOT override official weather — check for localized fog, windshield film, or glare.",
      );
      precautions.push(
        "Source disagreement detected between weather API and camera preview: verify road visibility directly before departing.",
      );
    } else {
      disagreements.push(
        "CONFLICT: Official weather reports reduced visibility while FogVision shows lower haze. Cameras can miss distant fog banks — prioritize caution.",
      );
      precautions.push(
        "Official weather indicates reduced visibility despite a clearer camera frame; drive cautiously and expect distant fog.",
      );
    }
  }

  if (officialVisM !== null && fogReportsActive.length > 0) {
    if (weatherSaysReduced) {
      agreements.push(
        `${fogReportsActive.length} unverified fog/visibility report(s) align with reduced official weather visibility.`,
      );
    } else {
      disagreements.push(
        `PARTIAL DISAGREEMENT: ${fogReportsActive.length} unverified community fog/visibility report(s) exist nearby even though official weather visibility is higher. Localized fog pockets may be present.`,
      );
      precautions.push(
        "Unverified local fog reports differ from gridded weather data; watch for localized low-visibility stretches.",
      );
    }
  }

  let sourceAgreement: SourceAgreementStatus = "insufficient_comparison";
  if (disagreements.some((d) => d.startsWith("CONFLICT:"))) {
    sourceAgreement = "conflict";
  } else if (disagreements.length > 0) {
    sourceAgreement = "partial_disagreement";
  } else if (agreements.length > 0) {
    sourceAgreement = "agree";
  }

  // ---------------------------------------------------------------------------
  // 7. Compute Separate Environmental Risk Output
  // ---------------------------------------------------------------------------
  const domains: RiskDomainResult[] = [];

  // Fog-related environmental risk (anchored strictly to official visibility — camera NEVER silently overrides!)
  if (officialVisM !== null) {
    let fogIdx = 0;
    if (officialVisM <= rules.denseFogMeters) {
      fogIdx = 90;
    } else if (officialVisM <= 1000) {
      fogIdx = 65;
    } else if (officialVisM <= rules.reducedVisibilityMeters) {
      fogIdx = 42;
    } else if (officialVisM <= 5000) {
      fogIdx = 22;
    } else {
      fogIdx = 5;
    }
    const explanation =
      cameraSuitable && !weatherSaysReduced && cameraSaysHaze
        ? `Anchored to official Open-Meteo visibility (${(officialVisM / 1000).toFixed(1)} km). Camera haze indicator (${cam?.hazeIndicator?.toFixed(1)}/100) was flagged as a conflict and did NOT silently override official data.`
        : `Derived strictly from official Open-Meteo visibility (${(officialVisM / 1000).toFixed(1)} km).`;
    domains.push({
      domain: "fog",
      label: "Fog / Visibility Risk",
      status: "evaluated",
      index: fogIdx,
      level: classifyRiskLevel(fogIdx),
      weight: rules.fogWeight,
      sourceNote: "Open-Meteo Weather API",
      explanation,
    });
    if (fogIdx >= 40) {
      precautions.push(
        "Use low-beam/fog lights, slow down, and increase following distance for reduced sightlines.",
      );
    }
  } else {
    domains.push({
      domain: "fog",
      label: "Fog / Visibility Risk",
      status: "unavailable",
      index: null,
      level: "insufficient_data",
      weight: rules.fogWeight,
      sourceNote: "Missing official visibility",
      explanation:
        "Official visibility measurement is unavailable. Missing visibility is NEVER treated as zero fog risk, and camera heuristics cannot replace official measurements.",
    });
    precautions.push(
      "Official visibility data is missing; confirm local fog conditions directly before travel.",
    );
    why.push("Fog risk domain excluded because official visibility is missing (never scored as 0).");
  }

  // Air quality risk (strictly separate respiratory hazard)
  if (aq && (aq.european_aqi !== null || aq.pm2_5 !== null)) {
    const eaqi = aq.european_aqi;
    let aqIdx = 15;
    let aqDetail = "";
    if (eaqi !== null) {
      if (eaqi >= 100) aqIdx = 92;
      else if (eaqi >= rules.poorEaqiThreshold) aqIdx = 72;
      else if (eaqi >= 60) aqIdx = 52;
      else if (eaqi >= rules.moderateEaqiThreshold) aqIdx = 32;
      else aqIdx = 10;
      aqDetail = `European AQI ${eaqi.toFixed(0)} (PM2.5: ${aq.pm2_5 ?? "—"} μg/m³). Evaluated separately from visibility.`;
    } else if (aq.pm2_5 !== null) {
      aqIdx = aq.pm2_5 >= 150 ? 90 : aq.pm2_5 >= 75 ? 70 : aq.pm2_5 >= 35 ? 45 : 18;
      aqDetail = `PM2.5 ${aq.pm2_5.toFixed(1)} μg/m³ (EAQI unavailable). Evaluated separately from visibility.`;
    }
    domains.push({
      domain: "air_quality",
      label: "Air Quality Risk (Respiratory)",
      status: "evaluated",
      index: aqIdx,
      level: classifyRiskLevel(aqIdx),
      weight: rules.airQualityWeight,
      sourceNote: "Open-Meteo Air Quality API",
      explanation: aqDetail,
    });
    if (aqIdx >= 60) {
      precautions.push(
        "Air quality poses a separate respiratory exposure hazard: consider N95/FFP2 protection outdoors and cabin air recirculation.",
      );
    }
  } else {
    domains.push({
      domain: "air_quality",
      label: "Air Quality Risk (Respiratory)",
      status: "unavailable",
      index: null,
      level: "insufficient_data",
      weight: rules.airQualityWeight,
      sourceNote: "Open-Meteo Air Quality API unavailable",
      explanation: "Air quality data is unavailable and excluded (never treated as clean air).",
    });
  }

  // Precipitation & freezing surface risk
  if (wx && wx.precipitation_mm !== null) {
    const precip = wx.precipitation_mm;
    const nearFreezing = wx.temperature_c !== null && wx.temperature_c <= 3;
    let pIdx = precip >= 5 ? 85 : precip >= 1.5 ? 60 : precip >= 0.2 ? 32 : 0;
    if (precip > 0 && nearFreezing) pIdx = Math.min(100, pIdx + 15);
    if (precip === 0 && wx.temperature_c !== null && wx.temperature_c <= 0) {
      pIdx = 35; // Possible residual black ice even without active precipitation
    }
    domains.push({
      domain: "precipitation",
      label: "Precipitation & Surface Risk",
      status: "evaluated",
      index: pIdx,
      level: classifyRiskLevel(pIdx),
      weight: rules.precipitationWeight,
      sourceNote: "Open-Meteo Weather API",
      explanation: nearFreezing
        ? `Precipitation ${precip.toFixed(2)} mm with near-freezing temperature (${wx.temperature_c?.toFixed(1)} °C).`
        : `Precipitation ${precip.toFixed(2)} mm (temperature: ${wx.temperature_c?.toFixed(1) ?? "—"} °C).`,
    });
    if (pIdx >= 35) {
      precautions.push(
        "Watch for wet, slushy, or icy road surfaces; increase braking distance.",
      );
    }
  } else {
    domains.push({
      domain: "precipitation",
      label: "Precipitation & Surface Risk",
      status: "unavailable",
      index: null,
      level: "insufficient_data",
      weight: rules.precipitationWeight,
      sourceNote: "Precipitation unavailable",
      explanation: "Precipitation reading is unavailable and excluded (never assumed dry).",
    });
  }

  // Community hazard evidence (always explicitly unverified)
  if (activeIndependent.length > 0 && !input.reportsError) {
    const severityPoints: Record<string, number> = {
      low: 25,
      moderate: 50,
      high: 75,
      severe: 90,
    };
    const strongest = activeIndependent.reduce((best, item) =>
      (severityPoints[item.severity] ?? 50) * item.reliability_weight >
      (severityPoints[best.severity] ?? 50) * best.reliability_weight
        ? item
        : best,
    );
    const raw =
      (severityPoints[strongest.severity] ?? 50) * Math.max(0.25, strongest.reliability_weight) +
      (corroboratedReports.length > 0 ? 10 : 0);
    const cIdx = round1(clamp(raw, 0, 100));
    domains.push({
      domain: "community_hazards",
      label: "Community Hazard Evidence (Unverified)",
      status: "evaluated",
      index: cIdx,
      level: classifyRiskLevel(cIdx),
      weight: rules.communityWeight,
      sourceNote: `${activeIndependent.length} unverified report(s)`,
      explanation: `${activeIndependent.length} active independent unverified report(s) (${corroboratedReports.length} corroborated). Never presented as confirmed incidents.`,
    });
    if (cIdx >= 40) {
      precautions.push(
        "Nearby unverified community hazard reports exist — remain alert for localized disruptions.",
      );
    }
  } else {
    domains.push({
      domain: "community_hazards",
      label: "Community Hazard Evidence (Unverified)",
      status: "unavailable",
      index: null,
      level: "insufficient_data",
      weight: rules.communityWeight,
      sourceNote: input.reportsError ? "Reports API unavailable" : "No active reports",
      explanation: input.reportsError
        ? "Community reports service failed; absence of data does not imply hazard-free roads."
        : "No active independent community hazard reports nearby. Absence of reports does not mean roads are clear.",
    });
  }

  const evaluatedDomains = domains.filter((d) => d.status === "evaluated" && d.index !== null);
  const totalWeight = domains.reduce((acc, d) => acc + d.weight, 0);
  const evalWeight = evaluatedDomains.reduce((acc, d) => acc + d.weight, 0);
  const coverage = totalWeight > 0 ? round1((evalWeight / totalWeight) * 100) / 100 : 0;

  let riskIndex: number | null = null;
  let riskLevel: RiskCategory = "insufficient_data";
  let riskExplanation =
    "Insufficient verified environmental evidence is available to compute a composite risk index.";

  if (evalWeight > 0) {
    riskIndex = round1(
      evaluatedDomains.reduce((acc, d) => acc + (d.index ?? 0) * (d.weight / evalWeight), 0),
    );
    riskLevel = coverage < 0.4 ? "insufficient_data" : classifyRiskLevel(riskIndex);
    riskExplanation =
      riskLevel === "insufficient_data"
        ? `Only ${Math.round(coverage * 100)}% of configured evidence weight is available; no reliable risk category can be assigned.`
        : `Rule-based composite index is ${riskIndex.toFixed(1)}/100 (${riskLevel}) across ${Math.round(coverage * 100)}% of configured evidence weight.`;
  }

  // ---------------------------------------------------------------------------
  // 8. Compute Separate Evidence Confidence Index
  // ---------------------------------------------------------------------------
  const allSources: EvidenceSourceAssessment[] = [
    {
      id: "weather_api",
      label: "Weather API (Open-Meteo)",
      timestamp: wxTs,
      ageMinutes: wxAge,
      freshness: wxFreshness,
      availability: wxAvailability,
      quality: wxQuality,
      summary: wxSummary,
      issues: wxIssues,
    },
    {
      id: "air_quality_api",
      label: "Air Quality API (Open-Meteo)",
      timestamp: aqTs,
      ageMinutes: aqAge,
      freshness: aqFreshness,
      availability: aqAvailability,
      quality: aqQuality,
      summary: aqSummary,
      issues: aqIssues,
    },
    {
      id: "camera_analysis",
      label: "Camera Analysis (FogVision)",
      timestamp: camTs,
      ageMinutes: camAge,
      freshness: camFreshness,
      availability: camAvailability,
      quality: camQuality,
      summary: camSummary,
      issues: camIssues,
    },
    {
      id: "gps",
      label: "GPS / Location (LiveSense)",
      timestamp: gpsTs,
      ageMinutes: gpsAge,
      freshness: gpsFreshness,
      availability: gpsAvailability,
      quality: gpsQuality,
      summary: gpsSummary,
      issues: gpsIssues,
    },
    {
      id: "community_reports",
      label: "Community Reports (Unverified)",
      timestamp: newestReportTs,
      ageMinutes: repAge,
      freshness: repFreshness,
      availability: repAvailability,
      quality: repQuality,
      summary: repSummary,
      issues: repIssues,
    },
  ];

  const qualityPoints: Record<EvidenceQuality, number> = {
    strong: 100,
    moderate: 72,
    weak: 38,
    inconclusive: 20,
    unavailable: 0,
  };
  const confidenceWeights: Record<FusionSourceId, number> = {
    weather_api: 0.35,
    air_quality_api: 0.15,
    camera_analysis: 0.15,
    gps: 0.2,
    community_reports: 0.15,
  };

  let confScore = allSources.reduce(
    (acc, src) => acc + qualityPoints[src.quality] * confidenceWeights[src.id],
    0,
  );

  if (sourceAgreement === "conflict") {
    confScore -= 18;
    reducedReasons.push("Conflicting signals detected between independent sources.");
  } else if (sourceAgreement === "partial_disagreement") {
    confScore -= 8;
    reducedReasons.push("Partial disagreement between weather data and local reports.");
  }

  confScore = round1(clamp(confScore, 0, 100));
  let confLevel = classifyConfidenceLevel(confScore);

  // Never grant "high" confidence when official visibility is missing or conflicts exist.
  if ((officialVisM === null || sourceAgreement === "conflict") && confLevel === "high") {
    confLevel = "moderate";
  }

  const availableCount = allSources.filter((s) => s.availability !== "unavailable").length;
  const freshCount = allSources.filter((s) => s.freshness === "fresh").length;

  why.unshift(
    `Evaluated ${availableCount} of 5 input sources (${Math.round(coverage * 100)}% risk domain weight covered).`,
  );
  if (officialVisM !== null) {
    why.push("Fog risk uses official weather visibility as the primary authoritative signal.");
  }
  if (sourceAgreement === "conflict") {
    why.push(
      "Source conflict penalty (-18 confidence pts) applied because independent sources disagree.",
    );
  }
  if (cam && cam.status === "analyzed") {
    why.push(
      "Camera visual haze is treated as supplementary heuristic evidence only — never a substitute for visibility in metres.",
    );
  }
  if (activeIndependent.length > 0) {
    why.push(
      "Community reports remain unverified and weighted strictly by freshness and independent corroboration.",
    );
  }

  if (precautions.length === 0) {
    precautions.push(
      "Continue monitoring live conditions — winter fog and air quality can shift rapidly.",
    );
  }

  return {
    generatedAt: now.toISOString(),
    sources: {
      weather_api: allSources[0],
      air_quality_api: allSources[1],
      camera_analysis: allSources[2],
      gps: allSources[3],
      community_reports: allSources[4],
    },
    environmentalRisk: {
      index: riskIndex,
      level: riskLevel,
      coverage,
      domains,
      explanation: riskExplanation,
    },
    evidenceConfidence: {
      index: confScore,
      level: confLevel,
      availabilitySummary: `${availableCount}/5 input sources present`,
      freshnessSummary: `${freshCount}/5 sources fresh`,
      cameraSuitability: camSuitability,
      gpsQuality: gpsQualityLabel,
      sourceAgreement,
      agreements,
      disagreements,
      reducedConfidenceReasons: reducedReasons,
    },
    precautions,
    whyThisResult: why,
    neverSafeNotice:
      "DHUNDHGUARD never certifies or labels a route safe. Even high confidence reflects evidence quality and freshness only.",
    methodologyNotice:
      "Deterministic, configurable rule-based fusion index (0–100) — NOT an AI prediction or calibrated probability.",
  };
}
