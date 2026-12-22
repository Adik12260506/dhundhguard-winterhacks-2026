import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import { ApiError } from "../services/apiClient";
import * as service from "../services/dhundhguardService";

const MOCK_NOW = "2026-12-20T09:00:00Z";

function mockWeatherPayload(visibility: number | null = 160) {
  return {
    status: 200,
    requestId: "req-wx-1",
    durationMs: 14,
    data: {
      coordinates: { latitude: 28.6139, longitude: 77.209 },
      weather: {
        observation_time: MOCK_NOW,
        temperature_c: 3.2,
        relative_humidity_pct: 97,
        visibility_m: visibility,
        wind_speed_kmh: 4.5,
        precipitation_mm: 0.0,
        units: {
          temperature_c: "°C",
          relative_humidity_pct: "%",
          visibility_m: "m",
          wind_speed_kmh: "km/h",
          precipitation_mm: "mm",
        },
      },
      hourly_forecast: [
        {
          time: MOCK_NOW,
          temperature_c: 3.2,
          relative_humidity_pct: 97,
          visibility_m: visibility,
          wind_speed_kmh: 4.5,
          precipitation_mm: 0.0,
        },
      ],
      air_quality: {
        observation_time: MOCK_NOW,
        pm2_5: 92.0,
        pm10: 140.0,
        european_aqi: 96,
        us_aqi: 190,
        units: {
          pm2_5: "μg/m³",
          pm10: "μg/m³",
          european_aqi: "EAQI",
          us_aqi: "USAQI",
        },
      },
      hourly_air_quality: [],
      observation_timestamp: MOCK_NOW,
      retrieved_at: MOCK_NOW,
      sources: {
        weather: {
          provider: "open-meteo-weather",
          endpoint: "https://api.open-meteo.com/v1/forecast",
          status: "ok" as const,
          observation_time: MOCK_NOW,
          retrieved_at: MOCK_NOW,
          cached: false,
          resolved_coordinates: { latitude: 28.6, longitude: 77.2 },
          model_grid_distance_km: 3.4,
          error_message: null,
        },
      },
      data_availability: {
        temperature: true,
        relative_humidity: true,
        visibility: visibility !== null,
        wind_speed: true,
        precipitation: true,
        hourly_weather_forecast: true,
        pm2_5: true,
        pm10: true,
        european_aqi: true,
        us_aqi: true,
        hourly_air_quality_forecast: false,
        missing_measurements: visibility === null ? ["visibility"] : [],
      },
    },
  };
}

function mockRiskPayload(visibility: number | null = 160) {
  return {
    status: 200,
    requestId: "req-risk-1",
    durationMs: 18,
    data: {
      coordinates: { latitude: 28.6139, longitude: 77.209 },
      risk: {
        score: 58.4,
        category: "elevated" as const,
        evaluated_factor_coverage: 0.85,
        explanation: "Composite winter commute risk is 58.4/100 (elevated).",
        precautions: ["Use low-beam headlights or fog lamps and reduce speed."],
        disclaimer: "This heuristic risk score is not officially certified.",
        factors: [
          {
            name: "Visibility",
            hazard_domain: "visibility" as const,
            status: visibility === null ? ("missing" as const) : ("evaluated" as const),
            value: visibility,
            unit: "m",
            raw_score: visibility === null ? null : 89,
            weight: 0.3,
            weighted_contribution: visibility === null ? null : 31.4,
            severity: visibility === null ? null : ("severe" as const),
            explanation: "Dense fog/very low visibility.",
          },
          {
            name: "Air Quality",
            hazard_domain: "air_quality" as const,
            status: "evaluated" as const,
            value: 96,
            unit: "EAQI",
            raw_score: 87,
            weight: 0.15,
            weighted_contribution: 15.35,
            severity: "severe" as const,
            explanation: "Very poor air quality evaluated independently from visibility.",
          },
        ],
      },
      confidence: {
        score: 84.0,
        classification: "high" as const,
        checks: [
          {
            name: "Observation Freshness",
            status: "ok" as const,
            score: 100,
            weight: 0.25,
            detail: "weather age=5 min",
          },
        ],
        missing_data: ["community_hazard_reports"],
        reasons_for_reduced_confidence: ["No community hazard reports available."],
        safety_notice: "A high confidence score never implies that a journey is safe.",
      },
      weather: mockWeatherPayload(visibility).data.weather,
      air_quality: mockWeatherPayload(visibility).data.air_quality,
      observation_timestamp: MOCK_NOW,
      retrieved_at: MOCK_NOW,
      sources: mockWeatherPayload(visibility).data.sources,
      data_availability: mockWeatherPayload(visibility).data.data_availability,
    },
  };
}

describe("DHUNDHGUARD user journey", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("navigates from landing page to dashboard, searches location, and views risk details", async () => {
    const user = userEvent.setup();

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "req-rep-0",
      durationMs: 5,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "req-nb-0",
      durationMs: 5,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "searchLocations").mockResolvedValueOnce({
      status: 200,
      requestId: "req-loc-1",
      durationMs: 22,
      data: {
        query: "Delhi",
        provider: "openstreetmap-nominatim",
        results: [
          {
            display_name: "New Delhi, India",
            latitude: 28.6139,
            longitude: 77.209,
            place_type: "city",
            country_code: "in",
          },
        ],
      },
    });
    vi.spyOn(service, "fetchWeather").mockResolvedValueOnce(mockWeatherPayload());
    vi.spyOn(service, "fetchRiskAssessment").mockResolvedValueOnce(mockRiskPayload());

    render(<App />);

    // Landing page -> Get Started
    expect(
      screen.getByRole("heading", { name: /travel smarter through winter fog/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /get started/i }));

    // Empty state on dashboard before selecting location
    expect(await screen.findByText(/no location selected yet/i)).toBeInTheDocument();

    // Search & select New Delhi
    await user.type(screen.getByLabelText(/search for a location/i), "Delhi");
    await user.click(screen.getByRole("button", { name: /^search$/i }));
    await user.click(await screen.findByRole("button", { name: /new delhi, india/i }));

    // Live dashboard metrics displayed
    expect(await screen.findByText("58.4")).toBeInTheDocument();
    expect(screen.getByText("3.2 °C")).toBeInTheDocument();
    expect(screen.getByText("160 m")).toBeInTheDocument();
    expect(screen.getByText("96 EAQI")).toBeInTheDocument();

    // Navigate to Risk Details
    await user.click(screen.getByRole("link", { name: /inspect factor breakdown/i }));
    expect(await screen.findByText(/factor breakdown & data confidence/i)).toBeInTheDocument();
    expect(
      screen.getByText(/very poor air quality evaluated independently from visibility/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/never implies that a journey is safe/i)).toBeInTheDocument();
    expect(
      screen.getByText("This heuristic risk score is not officially certified."),
    ).toBeInTheDocument();
  });

  it("shows real error state and supports retry when backend is unavailable", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "dhundhguard_selected_location_v1",
      JSON.stringify({
        latitude: 28.6139,
        longitude: 77.209,
        label: "New Delhi, India",
        source: "search",
      }),
    );
    window.history.pushState({}, "", "/dashboard");

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "req-rep-0",
      durationMs: 5,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "req-nb-0",
      durationMs: 5,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchWeather")
      .mockRejectedValueOnce(new ApiError("Backend unavailable.", { code: "network_error" }))
      .mockResolvedValueOnce(mockWeatherPayload(null));
    vi.spyOn(service, "fetchRiskAssessment")
      .mockRejectedValueOnce(new ApiError("Backend unavailable.", { code: "network_error" }))
      .mockResolvedValueOnce(mockRiskPayload(null));

    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Backend unavailable.");
    await user.click(screen.getByRole("button", { name: /^retry$/i }));

    await waitFor(() => {
      expect(screen.getByText("58.4")).toBeInTheDocument();
    });
    // Missing visibility shows "Unavailable" rather than a fake distance.
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
  });
});
