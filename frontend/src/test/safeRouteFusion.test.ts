import { describe, expect, it } from "vitest";

import type {
  HazardReportRecord,
  SelectedLocation,
  WeatherIntelligenceResponse,
} from "../types/api";
import type { FogVisionAnalysisResult } from "../utils/fogVisionAnalysis";
import { fuseEnvironmentalEvidence } from "../utils/safeRouteFusion";

const NOW = new Date("2026-12-22T06:00:00Z");
const FRESH_ISO = "2026-12-22T05:50:00Z";
const STALE_ISO = "2026-12-22T00:00:00Z";

function makeWeather(options: {
  visibility_m?: number | null;
  eaqi?: number | null;
  precip?: number | null;
  obsTime?: string;
} = {}): WeatherIntelligenceResponse {
  const obsTime = options.obsTime ?? FRESH_ISO;
  return {
    coordinates: { latitude: 28.6139, longitude: 77.209 },
    weather: {
      observation_time: obsTime,
      temperature_c: 11.0,
      relative_humidity_pct: 60,
      visibility_m: options.visibility_m === undefined ? 10000 : options.visibility_m,
      wind_speed_kmh: 7,
      precipitation_mm: options.precip === undefined ? 0 : options.precip,
      units: {
        temperature_c: "°C",
        relative_humidity_pct: "%",
        visibility_m: "m",
        wind_speed_kmh: "km/h",
        precipitation_mm: "mm",
      },
    },
    hourly_forecast: [],
    air_quality:
      options.eaqi === null
        ? null
        : {
            observation_time: obsTime,
            pm2_5: 18,
            pm10: 32,
            european_aqi: options.eaqi ?? 25,
            us_aqi: 62,
            units: { pm2_5: "μg/m³", pm10: "μg/m³", european_aqi: "EAQI", us_aqi: "USAQI" },
          },
    hourly_air_quality: [],
    observation_timestamp: obsTime,
    retrieved_at: obsTime,
    sources: {
      weather: {
        provider: "open-meteo-weather",
        endpoint: "https://api.open-meteo.com/v1/forecast",
        status: "ok",
        observation_time: obsTime,
        retrieved_at: obsTime,
        cached: false,
        resolved_coordinates: { latitude: 28.6, longitude: 77.2 },
        model_grid_distance_km: 3.1,
        error_message: null,
      },
      air_quality: {
        provider: "open-meteo-air-quality",
        endpoint: "https://air-quality-api.open-meteo.com/v1/air-quality",
        status: "ok",
        observation_time: obsTime,
        retrieved_at: obsTime,
        cached: false,
        resolved_coordinates: { latitude: 28.6, longitude: 77.2 },
        model_grid_distance_km: 2.0,
        error_message: null,
      },
    },
    data_availability: {
      temperature: true,
      relative_humidity: true,
      visibility: options.visibility_m !== null,
      wind_speed: true,
      precipitation: options.precip !== null,
      hourly_weather_forecast: false,
      pm2_5: options.eaqi !== null,
      pm10: options.eaqi !== null,
      european_aqi: options.eaqi !== null,
      us_aqi: options.eaqi !== null,
      hourly_air_quality_forecast: false,
      missing_measurements: [],
    },
  };
}

function makeCamera(options: {
  status: "analyzed" | "inconclusive";
  haze?: number | null;
  reason?: string | null;
}): FogVisionAnalysisResult {
  return {
    status: options.status,
    analyzedAt: FRESH_ISO,
    hazeIndicator: options.haze === undefined ? 74 : options.haze,
    hazeClassification: options.status === "analyzed" ? "heavy_haze" : null,
    imageQuality: options.status === "analyzed" ? "good" : "poor",
    analysisConfidence: options.status === "analyzed" ? 82 : 20,
    confidenceLevel: options.status === "analyzed" ? "high" : "low",
    inconclusiveReason: options.reason ?? null,
    metrics: {
      width: 320,
      height: 240,
      meanBrightness: 140,
      brightnessStdDev: 20,
      p05Intensity: 100,
      p95Intensity: 190,
      dynamicRange: 90,
      localContrast: 10,
      edgeStrength: 40,
      sharpnessVariance: options.status === "analyzed" ? 180 : 12,
      darkPixelRatio: 0,
      brightPixelRatio: 0,
      midBrightVeilRatio: 0.6,
      contrastDegradationScore: 70,
    },
    detectedCharacteristics: [],
    limitations: ["Not scientifically validated."],
  };
}

const GPS_GOOD: SelectedLocation = {
  latitude: 28.6139,
  longitude: 77.209,
  label: "LiveSense GPS",
  source: "geolocation",
  accuracyMeters: 25,
  timestamp: FRESH_ISO,
};

function makeReport(overrides: Partial<HazardReportRecord> = {}): HazardReportRecord {
  return {
    id: "r-1",
    hazard_type: "dense_fog",
    severity: "high",
    latitude: 28.614,
    longitude: 77.209,
    location_label: "Ring Road",
    description: "Dense fog patch.",
    reported_at: FRESH_ISO,
    expires_at: "2026-12-22T10:00:00Z",
    distance_km: 0.2,
    age_minutes: 10,
    is_expired: false,
    is_duplicate: false,
    duplicate_of: null,
    corroboration_count: 2,
    status: "corroborated",
    authority_verified: false,
    reliability_weight: 0.95,
    reliability_notice: "Unverified community report.",
    ...overrides,
  };
}

describe("safeRouteFusion engine", () => {
  it("flags source conflict without letting camera heuristic silently override official weather", () => {
    const result = fuseEnvironmentalEvidence({
      location: GPS_GOOD,
      weather: makeWeather({ visibility_m: 10000 }),
      nearbyReports: [],
      cameraAnalysis: makeCamera({ status: "analyzed", haze: 78 }),
      now: NOW,
    });

    expect(result.evidenceConfidence.sourceAgreement).toBe("conflict");
    expect(result.evidenceConfidence.level).not.toBe("high");
    const fogDomain = result.environmentalRisk.domains.find((d) => d.domain === "fog");
    expect(fogDomain?.index).toBe(5);
    expect(fogDomain?.explanation).toContain("did NOT silently override official data");
    expect(result.evidenceConfidence.disagreements.some((d) => d.startsWith("CONFLICT:"))).toBe(true);
    expect(result.neverSafeNotice.toLowerCase()).toContain("never certifies or labels a route safe");
  });

  it("never treats missing visibility as zero fog risk and caps confidence", () => {
    const result = fuseEnvironmentalEvidence({
      location: GPS_GOOD,
      weather: makeWeather({ visibility_m: null }),
      nearbyReports: [makeReport()],
      cameraAnalysis: null,
      now: NOW,
    });

    const fogDomain = result.environmentalRisk.domains.find((d) => d.domain === "fog");
    expect(fogDomain?.status).toBe("unavailable");
    expect(fogDomain?.index).toBeNull();
    expect(result.evidenceConfidence.level).not.toBe("high");
    expect(result.whyThisResult.some((w) => w.includes("never scored as 0"))).toBe(true);
  });

  it("never treats a blurry inconclusive camera image as fog evidence", () => {
    const result = fuseEnvironmentalEvidence({
      location: GPS_GOOD,
      weather: makeWeather({ visibility_m: 9000 }),
      nearbyReports: [],
      cameraAnalysis: makeCamera({
        status: "inconclusive",
        haze: null,
        reason: "Image appears blurry.",
      }),
      now: NOW,
    });

    expect(result.sources.camera_analysis.quality).toBe("inconclusive");
    expect(result.evidenceConfidence.sourceAgreement).toBe("insufficient_comparison");
    expect(result.whyThisResult.some((w) => w.toLowerCase().includes("blurry"))).toBe(true);
  });

  it("degrades gracefully on stale weather, expired reports, and coarse GPS", () => {
    const result = fuseEnvironmentalEvidence({
      location: { ...GPS_GOOD, accuracyMeters: 1450 },
      weather: makeWeather({ visibility_m: 1500, obsTime: STALE_ISO }),
      nearbyReports: [makeReport({ is_expired: true, status: "expired", reported_at: STALE_ISO })],
      cameraAnalysis: null,
      now: NOW,
    });

    expect(result.sources.weather_api.freshness).toBe("stale");
    expect(result.sources.gps.quality).toBe("weak");
    expect(result.sources.gps.issues.some((i) => i.includes("1450 m"))).toBe(true);
    const commDomain = result.environmentalRisk.domains.find(
      (d) => d.domain === "community_hazards",
    );
    expect(commDomain?.status).toBe("unavailable");
  });

  it("degrades gracefully when all APIs fail without fabricating zero risk", () => {
    const result = fuseEnvironmentalEvidence({
      location: null,
      weather: null,
      weatherError: "Backend offline",
      nearbyReports: [],
      reportsError: "Reports database unavailable",
      cameraAnalysis: null,
      now: NOW,
    });

    expect(result.environmentalRisk.index).toBeNull();
    expect(result.environmentalRisk.level).toBe("insufficient_data");
    expect(result.evidenceConfidence.level).toBe("insufficient");
    expect(result.sources.weather_api.issues[0]).toContain("Backend offline");
    expect(result.sources.community_reports.issues[0]).toContain("Reports database unavailable");
  });

  it("reports agreement cleanly when weather, camera, and community fog reports align", () => {
    const result = fuseEnvironmentalEvidence({
      location: GPS_GOOD,
      weather: makeWeather({ visibility_m: 250, eaqi: 95 }),
      nearbyReports: [makeReport()],
      cameraAnalysis: makeCamera({ status: "analyzed", haze: 76 }),
      now: NOW,
    });

    expect(result.evidenceConfidence.sourceAgreement).toBe("agree");
    expect(result.evidenceConfidence.agreements.length).toBeGreaterThanOrEqual(2);
    const commDomain = result.environmentalRisk.domains.find(
      (d) => d.domain === "community_hazards",
    );
    expect(commDomain?.explanation.toLowerCase()).toContain("unverified");
  });
});
