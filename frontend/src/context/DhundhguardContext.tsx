import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApiError } from "../services/apiClient";
import type { FogVisionAnalysisResult } from "../utils/fogVisionAnalysis";
import {
  fetchHazardReports,
  fetchNearbyHazardReports,
  fetchRiskAssessment,
  fetchWeather,
} from "../services/dhundhguardService";
import type {
  DeparturePlannerResponse,
  HazardReportRecord,
  RiskAssessmentResponse,
  RouteAssessmentResponse,
  RouteDepartureWindowsResponse,
  SelectedLocation,
  WeatherIntelligenceResponse,
} from "../types/api";

const LOCATION_STORAGE_KEY = "dhundhguard_selected_location_v1";

function loadStoredLocation(): SelectedLocation | null {
  try {
    const raw = window.localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<SelectedLocation>;
    if (
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number" &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      parsed.latitude >= -90 &&
      parsed.latitude <= 90 &&
      parsed.longitude >= -180 &&
      parsed.longitude <= 180 &&
      typeof parsed.label === "string" &&
      parsed.label.trim().length > 0 &&
      parsed.source !== "geolocation"
    ) {
      return {
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        label: parsed.label,
        source: parsed.source ?? "coordinates",
      };
    }
    return null;
  } catch {
    return null;
  }
}

interface DhundhguardContextValue {
  location: SelectedLocation | null;
  selectLocation: (loc: SelectedLocation) => void;
  clearLocation: () => void;

  weather: WeatherIntelligenceResponse | null;
  assessment: RiskAssessmentResponse | null;
  loading: boolean;
  error: string | null;
  errorCode: string | null;
  lastCheckedAt: string | null;
  refreshIntelligence: () => Promise<void>;

  reports: HazardReportRecord[];
  reportsLoading: boolean;
  reportsError: string | null;
  refreshReports: () => Promise<void>;

  nearbyReports: HazardReportRecord[];
  nearbyReportsLoading: boolean;
  nearbyReportsError: string | null;

  latestPlan: DeparturePlannerResponse | null;
  setLatestPlan: (plan: DeparturePlannerResponse | null) => void;

  routeAssessment: RouteAssessmentResponse | null;
  setRouteAssessment: (res: RouteAssessmentResponse | null) => void;
  routeWindows: RouteDepartureWindowsResponse | null;
  setRouteWindows: (res: RouteDepartureWindowsResponse | null) => void;

  fogVisionResult: FogVisionAnalysisResult | null;
  setFogVisionResult: (res: FogVisionAnalysisResult | null) => void;
}

const DhundhguardContext = createContext<DhundhguardContextValue | undefined>(undefined);

export function DhundhguardProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<SelectedLocation | null>(() => loadStoredLocation());
  const [weather, setWeather] = useState<WeatherIntelligenceResponse | null>(null);
  const [assessment, setAssessment] = useState<RiskAssessmentResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const [reports, setReports] = useState<HazardReportRecord[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);

  const [nearbyReports, setNearbyReports] = useState<HazardReportRecord[]>([]);
  const [nearbyReportsLoading, setNearbyReportsLoading] = useState(false);
  const [nearbyReportsError, setNearbyReportsError] = useState<string | null>(null);

  const [latestPlan, setLatestPlan] = useState<DeparturePlannerResponse | null>(null);
  const [routeAssessment, setRouteAssessment] = useState<RouteAssessmentResponse | null>(null);
  const [routeWindows, setRouteWindows] = useState<RouteDepartureWindowsResponse | null>(null);
  // Strictly in-memory numeric summary only (no image bytes persisted or uploaded).
  const [fogVisionResult, setFogVisionResult] = useState<FogVisionAnalysisResult | null>(null);

  const intelAbortRef = useRef<AbortController | null>(null);
  const reportsAbortRef = useRef<AbortController | null>(null);
  const nearbyAbortRef = useRef<AbortController | null>(null);

  const selectLocation = useCallback((loc: SelectedLocation) => {
    setLocation(loc);
    try {
      // Privacy safeguard: never persist precise GPS fixes to localStorage without explicit consent.
      if (loc.source === "geolocation") {
        window.localStorage.removeItem(LOCATION_STORAGE_KEY);
      } else {
        window.localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
      }
    } catch {
      // Ignore storage quota or private browsing errors.
    }
  }, []);

  const clearLocation = useCallback(() => {
    intelAbortRef.current?.abort();
    nearbyAbortRef.current?.abort();
    setLocation(null);
    setWeather(null);
    setAssessment(null);
    setNearbyReports([]);
    setNearbyReportsError(null);
    setFogVisionResult(null);
    setError(null);
    setErrorCode(null);
    setLastCheckedAt(null);
    try {
      window.localStorage.removeItem(LOCATION_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const refreshIntelligence = useCallback(async () => {
    if (!location) {
      return;
    }
    intelAbortRef.current?.abort();
    const controller = new AbortController();
    intelAbortRef.current = controller;

    setLoading(true);
    setError(null);
    setErrorCode(null);

    try {
      const [wxResult, riskResult] = await Promise.all([
        fetchWeather(location.latitude, location.longitude, 24, controller.signal),
        fetchRiskAssessment(location.latitude, location.longitude, 24, controller.signal),
      ]);
      if (controller.signal.aborted) {
        return;
      }
      setWeather(wxResult.data);
      setAssessment(riskResult.data);
      setLastCheckedAt(new Date().toISOString());
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      setWeather(null);
      setAssessment(null);
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorCode(err.code);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load weather intelligence.");
        setErrorCode("unknown_error");
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [location]);

  const refreshReports = useCallback(async () => {
    reportsAbortRef.current?.abort();
    const controller = new AbortController();
    reportsAbortRef.current = controller;

    setReportsLoading(true);
    setReportsError(null);

    try {
      const result = await fetchHazardReports({ includeExpired: false, limit: 100 }, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      setReports(result.data.reports);
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      setReports([]);
      setReportsError(err instanceof Error ? err.message : "Unable to load community reports.");
    } finally {
      if (!controller.signal.aborted) {
        setReportsLoading(false);
      }
    }
  }, []);

  const refreshNearbyReports = useCallback(async () => {
    if (!location) {
      return;
    }
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    nearbyAbortRef.current = controller;

    setNearbyReportsLoading(true);
    setNearbyReportsError(null);

    try {
      const result = await fetchNearbyHazardReports(
        {
          latitude: location.latitude,
          longitude: location.longitude,
          radiusKm: 25,
          includeExpired: false,
          limit: 50,
        },
        controller.signal,
      );
      if (controller.signal.aborted) {
        return;
      }
      setNearbyReports(result.data.reports);
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      setNearbyReports([]);
      setNearbyReportsError(
        err instanceof Error ? err.message : "Unable to load nearby community reports.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setNearbyReportsLoading(false);
      }
    }
  }, [location]);

  useEffect(() => {
    if (location) {
      void refreshIntelligence();
      void refreshNearbyReports();
    }
    return () => {
      intelAbortRef.current?.abort();
      nearbyAbortRef.current?.abort();
    };
  }, [location, refreshIntelligence, refreshNearbyReports]);

  useEffect(() => {
    void refreshReports();
    return () => {
      reportsAbortRef.current?.abort();
    };
  }, [refreshReports]);

  const value = useMemo<DhundhguardContextValue>(
    () => ({
      location,
      selectLocation,
      clearLocation,
      weather,
      assessment,
      loading,
      error,
      errorCode,
      lastCheckedAt,
      refreshIntelligence,
      reports,
      reportsLoading,
      reportsError,
      refreshReports,
      nearbyReports,
      nearbyReportsLoading,
      nearbyReportsError,
      latestPlan,
      setLatestPlan,
      routeAssessment,
      setRouteAssessment,
      routeWindows,
      setRouteWindows,
      fogVisionResult,
      setFogVisionResult,
    }),
    [
      location,
      selectLocation,
      clearLocation,
      weather,
      assessment,
      loading,
      error,
      errorCode,
      lastCheckedAt,
      refreshIntelligence,
      reports,
      reportsLoading,
      reportsError,
      refreshReports,
      nearbyReports,
      nearbyReportsLoading,
      nearbyReportsError,
      latestPlan,
      routeAssessment,
      routeWindows,
      fogVisionResult,
    ],
  );

  return <DhundhguardContext.Provider value={value}>{children}</DhundhguardContext.Provider>;
}

export function useDhundhguard(): DhundhguardContextValue {
  const ctx = useContext(DhundhguardContext);
  if (!ctx) {
    throw new Error("useDhundhguard must be used inside DhundhguardProvider.");
  }
  return ctx;
}
