import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../components/LeafletMap", () => ({
  LeafletMap: ({
    selectedLocation,
  }: {
    selectedLocation?: { latitude: number; longitude: number; accuracyMeters?: number; source: string } | null;
  }) => (
    <div data-testid="leaflet-map">
      {selectedLocation
        ? `${selectedLocation.source}:${selectedLocation.latitude},${selectedLocation.longitude}:±${selectedLocation.accuracyMeters ?? "none"}`
        : "no-loc"}
    </div>
  ),
}));

import { App } from "../App";
import * as service from "../services/dhundhguardService";

const NOW = "2026-12-22T05:10:00Z";

function mockWeather(lat: number, lon: number) {
  return {
    status: 200,
    requestId: "wx-gps",
    durationMs: 11,
    data: {
      coordinates: { latitude: lat, longitude: lon },
      weather: {
        observation_time: NOW,
        temperature_c: 9.5,
        relative_humidity_pct: 72,
        visibility_m: 4200,
        wind_speed_kmh: 6.2,
        precipitation_mm: 0,
        units: {
          temperature_c: "°C",
          relative_humidity_pct: "%",
          visibility_m: "m",
          wind_speed_kmh: "km/h",
          precipitation_mm: "mm",
        },
      },
      hourly_forecast: [],
      air_quality: null,
      hourly_air_quality: [],
      observation_timestamp: NOW,
      retrieved_at: NOW,
      sources: {},
      data_availability: {
        temperature: true,
        relative_humidity: true,
        visibility: true,
        wind_speed: true,
        precipitation: true,
        hourly_weather_forecast: false,
        pm2_5: false,
        pm10: false,
        european_aqi: false,
        us_aqi: false,
        hourly_air_quality_forecast: false,
        missing_measurements: [],
      },
    },
  };
}

function mockRisk(lat: number, lon: number) {
  return {
    status: 200,
    requestId: "risk-gps",
    durationMs: 14,
    data: {
      coordinates: { latitude: lat, longitude: lon },
      risk: {
        score: 22.0,
        category: "moderate" as const,
        evaluated_factor_coverage: 0.7,
        explanation: "Moderate winter commute risk.",
        precautions: ["Monitor visibility."],
        disclaimer: "Heuristic score — not officially certified.",
        factors: [],
      },
      confidence: {
        score: 76.0,
        classification: "moderate" as const,
        checks: [],
        missing_data: [],
        reasons_for_reduced_confidence: [],
        safety_notice: "High confidence never implies a journey is safe.",
      },
      weather: mockWeather(lat, lon).data.weather,
      air_quality: null,
      observation_timestamp: NOW,
      retrieved_at: NOW,
      sources: {},
      data_availability: mockWeather(lat, lon).data.data_availability,
    },
  };
}

describe("LIVESENSE GPS location intelligence", () => {
  const originalGeolocation = navigator.geolocation;

  afterEach(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: originalGeolocation,
    });
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("requests GPS only on click, forwards exact coordinates to weather/risk/nearby/map, and does not persist GPS to localStorage", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/dashboard");

    const getCurrentPosition = vi.fn(
      (
        success: PositionCallback,
        _error?: PositionErrorCallback | null,
        _options?: PositionOptions,
      ) => {
      success({
        coords: {
          latitude: 30.7333,
          longitude: 76.7794,
          accuracy: 18.4,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.parse(NOW),
      } as GeolocationPosition);
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    const wxSpy = vi.spyOn(service, "fetchWeather").mockResolvedValue(mockWeather(30.7333, 76.7794));
    const riskSpy = vi
      .spyOn(service, "fetchRiskAssessment")
      .mockResolvedValue(mockRisk(30.7333, 76.7794));
    const nearbySpy = vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "nb-1",
      durationMs: 6,
      data: {
        reports: [],
        total: 0,
        limit: 50,
        offset: 0,
        has_more: false,
        storage: "sqlite",
        note: "",
      },
    });
    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "rep-0",
      durationMs: 4,
      data: {
        reports: [],
        total: 0,
        limit: 100,
        offset: 0,
        has_more: false,
        storage: "sqlite",
        note: "",
      },
    });

    render(<App />);
    const liveSense = await screen.findByRole("region", { name: /livesense/i });

    expect(getCurrentPosition).not.toHaveBeenCalled();

    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 60000,
    });

    await waitFor(() => {
      expect(wxSpy).toHaveBeenCalledWith(30.7333, 76.7794, 24, expect.any(AbortSignal));
      expect(riskSpy).toHaveBeenCalledWith(30.7333, 76.7794, 24, expect.any(AbortSignal));
      expect(nearbySpy).toHaveBeenCalledWith(
        expect.objectContaining({ latitude: 30.7333, longitude: 76.7794, radiusKm: 25 }),
        expect.any(AbortSignal),
      );
    });

    expect(within(liveSense).getByText("±18 m")).toBeInTheDocument();
    expect(window.localStorage.getItem("dhundhguard_selected_location_v1")).toBeNull();

    // Navigate to Map and confirm marker + accuracy circle receive exact GPS fix.
    await user.click(within(liveSense).getByRole("link", { name: /view marker & accuracy circle/i }));
    expect(await screen.findByTestId("leaflet-map")).toHaveTextContent(
      "geolocation:30.7333,76.7794:±18",
    );
  });

  it("warns on inaccurate GPS and supports refreshing location", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/dashboard");

    const getCurrentPosition = vi.fn(
      (
        success: PositionCallback,
        _error?: PositionErrorCallback | null,
        _options?: PositionOptions,
      ) => {
      success({
        coords: {
          latitude: 28.6139,
          longitude: 77.209,
          accuracy: 1500,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.parse(NOW),
      } as GeolocationPosition);
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    vi.spyOn(service, "fetchWeather").mockResolvedValue(mockWeather(28.6139, 77.209));
    vi.spyOn(service, "fetchRiskAssessment").mockResolvedValue(mockRisk(28.6139, 77.209));
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "nb-2",
      durationMs: 4,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "rep-0",
      durationMs: 4,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });

    render(<App />);
    const liveSense = await screen.findByRole("region", { name: /livesense/i });
    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));

    expect(await within(liveSense).findByRole("alert")).toHaveTextContent(/coarse \(±1500 m\)/i);
    await user.click(within(liveSense).getByRole("button", { name: /refresh location/i }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it("handles permission denied, unavailable, and timeout errors with manual coordinate fallback", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/dashboard");

    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((_ok: PositionCallback, err: PositionErrorCallback) => {
        err({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "denied" } as GeolocationPositionError);
      })
      .mockImplementationOnce((_ok: PositionCallback, err: PositionErrorCallback) => {
        err({ code: 2, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "unavail" } as GeolocationPositionError);
      })
      .mockImplementationOnce((_ok: PositionCallback, err: PositionErrorCallback) => {
        err({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "timeout" } as GeolocationPositionError);
      });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "rep-0",
      durationMs: 4,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    const wxSpy = vi.spyOn(service, "fetchWeather").mockResolvedValue(mockWeather(31.1048, 77.1734));
    vi.spyOn(service, "fetchRiskAssessment").mockResolvedValue(mockRisk(31.1048, 77.1734));
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "nb-3",
      durationMs: 4,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });

    render(<App />);
    const liveSense = await screen.findByRole("region", { name: /livesense/i });

    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));
    expect(await within(liveSense).findByRole("alert")).toHaveTextContent(/permission was denied/i);

    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));
    expect(await within(liveSense).findByRole("alert")).toHaveTextContent(/unavailable/i);

    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));
    expect(await within(liveSense).findByRole("alert")).toHaveTextContent(/timed out/i);

    // Manual coordinate fallback works
    await user.type(within(liveSense).getByLabelText(/manual latitude/i), "31.1048");
    await user.type(within(liveSense).getByLabelText(/manual longitude/i), "77.1734");
    await user.click(within(liveSense).getByRole("button", { name: /use manual coordinates/i }));

    await waitFor(() => {
      expect(wxSpy).toHaveBeenCalledWith(31.1048, 77.1734, 24, expect.any(AbortSignal));
    });
  });

  it("handles unsupported geolocation browsers gracefully", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/dashboard");

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: undefined,
    });
    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "rep-0",
      durationMs: 4,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });

    render(<App />);
    const liveSense = await screen.findByRole("region", { name: /livesense/i });
    expect(within(liveSense).getByTestId("livesense-permission")).toHaveTextContent(/unsupported/i);

    await user.click(within(liveSense).getByRole("button", { name: /use my location/i }));
    expect(await within(liveSense).findByRole("alert")).toHaveTextContent(
      /does not support geolocation/i,
    );
  });
});
