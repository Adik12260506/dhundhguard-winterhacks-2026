export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
    request_id?: string | null;
  };
}

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  environment: string;
  timestamp: string;
}

export interface ApiResult<T> {
  data: T;
  requestId: string | null;
  durationMs: number;
  status: number;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface SelectedLocation extends Coordinates {
  label: string;
  source: "search" | "geolocation" | "coordinates" | "map";
  accuracyMeters?: number;
  timestamp?: string;
}

export interface WeatherObservations {
  observation_time: string | null;
  temperature_c: number | null;
  relative_humidity_pct: number | null;
  visibility_m: number | null;
  wind_speed_kmh: number | null;
  precipitation_mm: number | null;
  units: {
    temperature_c: string;
    relative_humidity_pct: string;
    visibility_m: string;
    wind_speed_kmh: string;
    precipitation_mm: string;
  };
}

export interface HourlyWeatherPoint {
  time: string;
  temperature_c: number | null;
  relative_humidity_pct: number | null;
  visibility_m: number | null;
  wind_speed_kmh: number | null;
  precipitation_mm: number | null;
}

export interface AirQualityReadings {
  observation_time: string | null;
  pm2_5: number | null;
  pm10: number | null;
  european_aqi: number | null;
  us_aqi: number | null;
  units: {
    pm2_5: string;
    pm10: string;
    european_aqi: string;
    us_aqi: string;
  };
}

export interface HourlyAirQualityPoint {
  time: string;
  pm2_5: number | null;
  pm10: number | null;
  european_aqi: number | null;
  us_aqi: number | null;
}

export interface SourceInfo {
  provider: string;
  endpoint: string;
  status: "ok" | "error";
  observation_time: string | null;
  retrieved_at: string;
  cached: boolean;
  resolved_coordinates: Coordinates | null;
  model_grid_distance_km: number | null;
  error_message: string | null;
}

export interface DataAvailability {
  temperature: boolean;
  relative_humidity: boolean;
  visibility: boolean;
  wind_speed: boolean;
  precipitation: boolean;
  hourly_weather_forecast: boolean;
  pm2_5: boolean;
  pm10: boolean;
  european_aqi: boolean;
  us_aqi: boolean;
  hourly_air_quality_forecast: boolean;
  missing_measurements: string[];
}

export interface WeatherIntelligenceResponse {
  coordinates: Coordinates;
  weather: WeatherObservations | null;
  hourly_forecast: HourlyWeatherPoint[];
  air_quality: AirQualityReadings | null;
  hourly_air_quality: HourlyAirQualityPoint[];
  observation_timestamp: string | null;
  retrieved_at: string;
  sources: Record<string, SourceInfo>;
  data_availability: DataAvailability;
}

export type HazardSeverity = "low" | "moderate" | "elevated" | "high" | "severe";
export type RiskCategory = HazardSeverity | "insufficient_data";
export type ConfidenceClassification = "high" | "moderate" | "low" | "insufficient";

export interface RiskFactor {
  name: string;
  hazard_domain:
    | "visibility"
    | "temperature"
    | "precipitation"
    | "wind"
    | "air_quality"
    | "community_hazards";
  status: "evaluated" | "missing" | "not_available";
  value: number | null;
  unit: string | null;
  raw_score: number | null;
  weight: number;
  weighted_contribution: number | null;
  severity: HazardSeverity | null;
  explanation: string;
}

export interface RiskAssessment {
  score: number | null;
  category: RiskCategory;
  factors: RiskFactor[];
  evaluated_factor_coverage: number;
  explanation: string;
  precautions: string[];
  disclaimer: string;
}

export interface ConfidenceCheck {
  name: string;
  status: "ok" | "degraded" | "missing" | "not_available";
  score: number;
  weight: number;
  detail: string;
}

export interface ConfidenceAssessment {
  score: number;
  classification: ConfidenceClassification;
  checks: ConfidenceCheck[];
  missing_data: string[];
  reasons_for_reduced_confidence: string[];
  safety_notice: string;
}

export interface RiskAssessmentResponse {
  coordinates: Coordinates;
  risk: RiskAssessment;
  confidence: ConfidenceAssessment;
  weather: WeatherObservations | null;
  air_quality: AirQualityReadings | null;
  observation_timestamp: string | null;
  retrieved_at: string;
  sources: Record<string, SourceInfo>;
  data_availability: DataAvailability;
}

export interface LocationSearchResult {
  display_name: string;
  latitude: number;
  longitude: number;
  place_type: string | null;
  country_code: string | null;
}

export interface LocationSearchResponse {
  query: string;
  provider: string;
  results: LocationSearchResult[];
}

export type HazardType =
  | "dense_fog"
  | "poor_visibility"
  | "road_blockage"
  | "accident"
  | "waterlogging"
  | "other_winter_hazard";

export type ReportSeverity = "low" | "moderate" | "high" | "severe";
export type ReportStatus = "unverified" | "corroborated" | "duplicate" | "expired";

export interface HazardReportCreate {
  hazard_type: HazardType;
  severity: ReportSeverity;
  latitude: number;
  longitude: number;
  location_label?: string;
  description: string;
  reported_at?: string;
}

export interface HazardReportRecord {
  id: string;
  hazard_type: HazardType;
  severity: ReportSeverity;
  latitude: number;
  longitude: number;
  location_label: string;
  description: string;
  reported_at: string;
  expires_at: string;
  distance_km: number | null;
  age_minutes: number;
  is_expired: boolean;
  is_duplicate: boolean;
  duplicate_of: string | null;
  corroboration_count: number;
  status: ReportStatus;
  authority_verified: boolean;
  reliability_weight: number;
  reliability_notice: string;
}

export interface HazardReportsListResponse {
  reports: HazardReportRecord[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  storage: string;
  note: string;
}

export interface HazardReportsSummaryResponse {
  total_in_scope: number;
  active_independent_count: number;
  corroborated_count: number;
  unverified_count: number;
  duplicate_count: number;
  expired_count: number;
  by_category: Record<string, number>;
  by_status: Record<string, number>;
  average_age_minutes: number | null;
  most_recent_reported_at: string | null;
  effective_reliability_weight: number;
  radius_km: number | null;
  storage: string;
  notice: string;
}

export interface RouteSummary {
  provider: string;
  status: "ok" | "no_route" | "unavailable";
  distance_km: number | null;
  duration_minutes: number | null;
  cached?: boolean;
  geometry: [number, number][];
  error_message: string | null;
}

export interface SamplingPolicy {
  max_samples: number;
  min_spacing_km: number;
  actual_samples: number;
}

export interface RouteSamplePoint {
  index: number;
  label: string;
  latitude: number;
  longitude: number;
  distance_from_origin_km: number;
  estimated_arrival_time: string;
  forecast_time: string | null;
  observation_age_minutes: number | null;
  data_status: "ok" | "partial" | "unavailable";
  cached: boolean;
  weather: WeatherObservations | null;
  air_quality: AirQualityReadings | null;
  risk_score: number | null;
  risk_category: RiskCategory;
  visibility_severity: HazardSeverity | null;
  air_quality_severity: HazardSeverity | null;
  confidence_score: number;
  confidence_classification: ConfidenceClassification;
  missing_data: string[];
  error_message: string | null;
}

export interface RouteRiskSummary {
  overall_risk_score: number | null;
  overall_risk_category: RiskCategory;
  is_complete: boolean;
  forecast_coverage: number;
  visibility_coverage: number;
  highest_risk_sample: RouteSamplePoint | null;
  average_confidence_score: number;
  confidence_classification: ConfidenceClassification;
  missing_data: string[];
  environmental_indicators: string[];
  warnings: string[];
  estimate_notice: string;
  safety_notice: string;
}

export interface RouteAssessmentResponse {
  origin: Coordinates;
  destination: Coordinates;
  departure_time: string;
  route: RouteSummary;
  sampling_policy: SamplingPolicy;
  samples: RouteSamplePoint[];
  summary: RouteRiskSummary;
  nearby_reports_count: number;
  retrieved_at: string;
}

export interface RouteDepartureWindow {
  departure_time: string;
  estimated_arrival_time: string;
  risk_score: number | null;
  risk_category: RiskCategory;
  confidence_score: number;
  confidence_classification: ConfidenceClassification;
  forecast_coverage: number;
  visibility_coverage: number;
  min_visibility_m: number | null;
  max_european_aqi: number | null;
  highest_risk_section_label: string | null;
  highest_risk_section_score: number | null;
  major_risk_changes: string[];
  missing_data: string[];
  is_recommended: boolean;
}

export interface RouteDepartureWindowsResponse {
  origin: Coordinates;
  destination: Coordinates;
  route: RouteSummary;
  sampling_policy: SamplingPolicy;
  windows: RouteDepartureWindow[];
  recommended_window: RouteDepartureWindow | null;
  recommendation_supported: boolean;
  recommendation_explanation: string;
  estimate_notice: string;
  retrieved_at: string;
}

export interface DepartureWindowOption {
  time: string;
  risk_score: number | null;
  risk_category: RiskCategory;
  visibility_m: number | null;
  temperature_c: number | null;
  precipitation_mm: number | null;
  wind_speed_kmh: number | null;
  european_aqi: number | null;
  visibility_severity: HazardSeverity | null;
  air_quality_severity: HazardSeverity | null;
  is_recommended: boolean;
}

export interface DeparturePlannerResponse {
  origin: Coordinates;
  destination: Coordinates | null;
  planned_departure: string | null;
  route: RouteSummary | null;
  hourly_options: DepartureWindowOption[];
  recommended_window: DepartureWindowOption | null;
  explanation: string;
  retrieved_at: string;
}
