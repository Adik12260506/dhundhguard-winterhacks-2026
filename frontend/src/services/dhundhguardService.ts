import type {
  ApiResult,
  DeparturePlannerResponse,
  HazardReportCreate,
  HazardReportRecord,
  HazardReportsListResponse,
  HazardReportsSummaryResponse,
  HazardType,
  LocationSearchResponse,
  RiskAssessmentResponse,
  RouteAssessmentResponse,
  RouteDepartureWindowsResponse,
  WeatherIntelligenceResponse,
} from "../types/api";
import { apiRequest } from "./apiClient";

export async function searchLocations(
  query: string,
  limit = 6,
  signal?: AbortSignal,
): Promise<ApiResult<LocationSearchResponse>> {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: String(limit),
  });
  return apiRequest<LocationSearchResponse>(`/api/v1/locations/search?${params.toString()}`, {
    signal,
  });
}

export async function fetchWeather(
  latitude: number,
  longitude: number,
  forecastHours = 24,
  signal?: AbortSignal,
): Promise<ApiResult<WeatherIntelligenceResponse>> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    forecast_hours: String(forecastHours),
  });
  return apiRequest<WeatherIntelligenceResponse>(`/api/v1/weather?${params.toString()}`, {
    signal,
  });
}

export async function fetchRiskAssessment(
  latitude: number,
  longitude: number,
  forecastHours = 24,
  signal?: AbortSignal,
): Promise<ApiResult<RiskAssessmentResponse>> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    forecast_hours: String(forecastHours),
  });
  return apiRequest<RiskAssessmentResponse>(`/api/v1/risk/assessment?${params.toString()}`, {
    signal,
  });
}

export async function fetchDeparturePlan(
  options: {
    originLat: number;
    originLon: number;
    destLat?: number;
    destLon?: number;
    plannedDeparture?: string;
    forecastHours?: number;
  },
  signal?: AbortSignal,
): Promise<ApiResult<DeparturePlannerResponse>> {
  const params = new URLSearchParams({
    origin_lat: String(options.originLat),
    origin_lon: String(options.originLon),
    forecast_hours: String(options.forecastHours ?? 24),
  });
  if (options.destLat !== undefined && options.destLon !== undefined) {
    params.set("dest_lat", String(options.destLat));
    params.set("dest_lon", String(options.destLon));
  }
  if (options.plannedDeparture) {
    params.set("planned_departure", options.plannedDeparture);
  }
  return apiRequest<DeparturePlannerResponse>(`/api/v1/planner/departure?${params.toString()}`, {
    signal,
  });
}

export async function fetchHazardReports(
  options: {
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
    category?: HazardType;
    includeExpired?: boolean;
    limit?: number;
    offset?: number;
  } = {},
  signal?: AbortSignal,
): Promise<ApiResult<HazardReportsListResponse>> {
  const params = new URLSearchParams();
  if (options.latitude !== undefined && options.longitude !== undefined) {
    params.set("latitude", String(options.latitude));
    params.set("longitude", String(options.longitude));
  }
  if (options.radiusKm !== undefined) {
    params.set("radius_km", String(options.radiusKm));
  }
  if (options.category) {
    params.set("category", options.category);
  }
  if (options.includeExpired !== undefined) {
    params.set("include_expired", String(options.includeExpired));
  }
  if (options.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  if (options.offset !== undefined) {
    params.set("offset", String(options.offset));
  }
  const qs = params.toString();
  return apiRequest<HazardReportsListResponse>(`/api/v1/reports${qs ? `?${qs}` : ""}`, {
    signal,
  });
}

export async function fetchNearbyHazardReports(
  options: {
    latitude: number;
    longitude: number;
    radiusKm?: number;
    category?: HazardType;
    includeExpired?: boolean;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal,
): Promise<ApiResult<HazardReportsListResponse>> {
  const params = new URLSearchParams({
    latitude: String(options.latitude),
    longitude: String(options.longitude),
    radius_km: String(options.radiusKm ?? 25),
    include_expired: String(options.includeExpired ?? false),
    limit: String(options.limit ?? 20),
    offset: String(options.offset ?? 0),
  });
  if (options.category) {
    params.set("category", options.category);
  }
  return apiRequest<HazardReportsListResponse>(`/api/v1/reports/nearby?${params.toString()}`, {
    signal,
  });
}

export async function fetchHazardReportsSummary(
  options: { latitude?: number; longitude?: number; radiusKm?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<HazardReportsSummaryResponse>> {
  const params = new URLSearchParams();
  if (options.latitude !== undefined && options.longitude !== undefined) {
    params.set("latitude", String(options.latitude));
    params.set("longitude", String(options.longitude));
    params.set("radius_km", String(options.radiusKm ?? 25));
  }
  const qs = params.toString();
  return apiRequest<HazardReportsSummaryResponse>(`/api/v1/reports/summary${qs ? `?${qs}` : ""}`, {
    signal,
  });
}

export async function fetchHazardReportById(
  reportId: string,
  signal?: AbortSignal,
): Promise<ApiResult<HazardReportRecord>> {
  return apiRequest<HazardReportRecord>(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    signal,
  });
}

export async function submitHazardReport(
  payload: HazardReportCreate,
  signal?: AbortSignal,
): Promise<ApiResult<HazardReportRecord>> {
  return apiRequest<HazardReportRecord>("/api/v1/reports", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function fetchRouteAssessment(
  options: {
    originLat: number;
    originLon: number;
    destLat: number;
    destLon: number;
    departureTime?: string;
    maxSamples?: number;
    minSpacingKm?: number;
  },
  signal?: AbortSignal,
): Promise<ApiResult<RouteAssessmentResponse>> {
  const params = new URLSearchParams({
    origin_lat: String(options.originLat),
    origin_lon: String(options.originLon),
    dest_lat: String(options.destLat),
    dest_lon: String(options.destLon),
    max_samples: String(options.maxSamples ?? 5),
    min_spacing_km: String(options.minSpacingKm ?? 15),
  });
  if (options.departureTime) {
    params.set("departure_time", options.departureTime);
  }
  return apiRequest<RouteAssessmentResponse>(`/api/v1/routes/assessment?${params.toString()}`, {
    signal,
  });
}

export async function fetchRouteDepartureWindows(
  options: {
    originLat: number;
    originLon: number;
    destLat: number;
    destLon: number;
    startTime?: string;
    windowCount?: number;
    intervalHours?: number;
    maxSamples?: number;
    minSpacingKm?: number;
  },
  signal?: AbortSignal,
): Promise<ApiResult<RouteDepartureWindowsResponse>> {
  const params = new URLSearchParams({
    origin_lat: String(options.originLat),
    origin_lon: String(options.originLon),
    dest_lat: String(options.destLat),
    dest_lon: String(options.destLon),
    window_count: String(options.windowCount ?? 8),
    interval_hours: String(options.intervalHours ?? 2),
    max_samples: String(options.maxSamples ?? 5),
    min_spacing_km: String(options.minSpacingKm ?? 15),
  });
  if (options.startTime) {
    params.set("start_time", options.startTime);
  }
  return apiRequest<RouteDepartureWindowsResponse>(
    `/api/v1/routes/departure-windows?${params.toString()}`,
    { signal },
  );
}
