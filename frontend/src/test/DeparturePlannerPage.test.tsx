import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../components/LeafletMap", () => ({
  LeafletMap: ({
    routeGeometry = [],
    routeSamples = [],
  }: {
    routeGeometry?: [number, number][];
    routeSamples?: { label: string }[];
  }) => (
    <div data-testid="leaflet-map">
      Route pts: {routeGeometry.length}, Samples: {routeSamples.map((s) => s.label).join(", ")}
    </div>
  ),
}));

import { App } from "../App";
import { ApiError } from "../services/apiClient";
import * as service from "../services/dhundhguardService";

const NOW = "2026-12-20T12:00:00Z";
const LATER = "2026-12-20T14:00:00Z";

function sampleAssessment() {
  return {
    status: 200,
    requestId: "req-route-1",
    durationMs: 32,
    data: {
      origin: { latitude: 30.7333, longitude: 76.7794 },
      destination: { latitude: 30.6942, longitude: 76.8606 },
      departure_time: NOW,
      route: {
        provider: "osrm",
        status: "ok" as const,
        distance_km: 11.45,
        duration_minutes: 14.8,
        cached: false,
        geometry: [
          [30.7333, 76.7794] as [number, number],
          [30.71, 76.82] as [number, number],
          [30.6942, 76.8606] as [number, number],
        ],
        error_message: null,
      },
      sampling_policy: { max_samples: 5, min_spacing_km: 15, actual_samples: 2 },
      samples: [
        {
          index: 0,
          label: "Origin",
          latitude: 30.7333,
          longitude: 76.7794,
          distance_from_origin_km: 0,
          estimated_arrival_time: NOW,
          forecast_time: NOW,
          observation_age_minutes: 5,
          data_status: "ok" as const,
          cached: false,
          weather: {
            observation_time: NOW,
            temperature_c: 4.0,
            relative_humidity_pct: 94,
            visibility_m: 320,
            wind_speed_kmh: 5,
            precipitation_mm: 0,
            units: {
              temperature_c: "°C",
              relative_humidity_pct: "%",
              visibility_m: "m",
              wind_speed_kmh: "km/h",
              precipitation_mm: "mm",
            },
          },
          air_quality: {
            observation_time: NOW,
            pm2_5: 60,
            pm10: 85,
            european_aqi: 74,
            us_aqi: 155,
            units: { pm2_5: "μg/m³", pm10: "μg/m³", european_aqi: "EAQI", us_aqi: "USAQI" },
          },
          risk_score: 52.3,
          risk_category: "elevated" as const,
          visibility_severity: "high" as const,
          air_quality_severity: "high" as const,
          confidence_score: 90,
          confidence_classification: "high" as const,
          missing_data: [],
          error_message: null,
        },
        {
          index: 1,
          label: "Destination",
          latitude: 30.6942,
          longitude: 76.8606,
          distance_from_origin_km: 11.45,
          estimated_arrival_time: LATER,
          forecast_time: LATER,
          observation_age_minutes: 5,
          data_status: "ok" as const,
          cached: false,
          weather: {
            observation_time: LATER,
            temperature_c: 6.0,
            relative_humidity_pct: 80,
            visibility_m: 2000,
            wind_speed_kmh: 7,
            precipitation_mm: 0,
            units: {
              temperature_c: "°C",
              relative_humidity_pct: "%",
              visibility_m: "m",
              wind_speed_kmh: "km/h",
              precipitation_mm: "mm",
            },
          },
          air_quality: null,
          risk_score: 26.0,
          risk_category: "moderate" as const,
          visibility_severity: "moderate" as const,
          air_quality_severity: null,
          confidence_score: 72,
          confidence_classification: "moderate" as const,
          missing_data: ["european_aqi"],
          error_message: null,
        },
      ],
      summary: {
        overall_risk_score: 46.8,
        overall_risk_category: "elevated" as const,
        is_complete: true,
        forecast_coverage: 1.0,
        visibility_coverage: 1.0,
        highest_risk_sample: null,
        average_confidence_score: 81.0,
        confidence_classification: "high" as const,
        missing_data: ["european_aqi"],
        environmental_indicators: ["Low visibility forecast (minimum 320 m)."],
        warnings: [],
        estimate_notice:
          "These results are modeled environmental estimates along sampled route coordinates, not verified physical road-condition measurements.",
        safety_notice:
          "A route is never labeled safe on the basis of incomplete data.",
      },
      nearby_reports_count: 0,
      retrieved_at: NOW,
    },
  };
}

function sampleWindows(supported = true) {
  return {
    status: 200,
    requestId: "req-win-1",
    durationMs: 25,
    data: {
      origin: { latitude: 30.7333, longitude: 76.7794 },
      destination: { latitude: 30.6942, longitude: 76.8606 },
      route: sampleAssessment().data.route,
      sampling_policy: sampleAssessment().data.sampling_policy,
      windows: [
        {
          departure_time: NOW,
          estimated_arrival_time: NOW,
          risk_score: supported ? 48.0 : null,
          risk_category: supported ? ("elevated" as const) : ("insufficient_data" as const),
          confidence_score: supported ? 86 : 30,
          confidence_classification: supported ? ("high" as const) : ("insufficient" as const),
          forecast_coverage: supported ? 1.0 : 0.0,
          visibility_coverage: supported ? 1.0 : 0.0,
          min_visibility_m: supported ? 320 : null,
          max_european_aqi: supported ? 74 : null,
          highest_risk_section_label: supported ? "Origin" : null,
          highest_risk_section_score: supported ? 52.3 : null,
          major_risk_changes: ["Baseline comparison window."],
          missing_data: [],
          is_recommended: false,
        },
        {
          departure_time: LATER,
          estimated_arrival_time: LATER,
          risk_score: supported ? 18.0 : null,
          risk_category: supported ? ("low" as const) : ("insufficient_data" as const),
          confidence_score: supported ? 88 : 30,
          confidence_classification: supported ? ("high" as const) : ("insufficient" as const),
          forecast_coverage: supported ? 1.0 : 0.0,
          visibility_coverage: supported ? 1.0 : 0.0,
          min_visibility_m: supported ? 8000 : null,
          max_european_aqi: supported ? 35 : null,
          highest_risk_section_label: supported ? "Destination" : null,
          highest_risk_section_score: supported ? 18.0 : null,
          major_risk_changes: ["Minimum visibility improves to 8.0 km."],
          missing_data: [],
          is_recommended: supported,
        },
      ],
      recommended_window: supported
        ? {
            departure_time: LATER,
            estimated_arrival_time: LATER,
            risk_score: 18.0,
            risk_category: "low" as const,
            confidence_score: 88,
            confidence_classification: "high" as const,
            forecast_coverage: 1.0,
            visibility_coverage: 1.0,
            min_visibility_m: 8000,
            max_european_aqi: 35,
            highest_risk_section_label: "Destination",
            highest_risk_section_score: 18.0,
            major_risk_changes: ["Minimum visibility improves to 8.0 km."],
            missing_data: [],
            is_recommended: true,
          }
        : null,
      recommendation_supported: supported,
      recommendation_explanation: supported
        ? "Potentially lower-risk window identified with 100% forecast coverage."
        : "No reliable departure recommendation can be made due to inadequate forecast coverage.",
      estimate_notice: "Departure window comparisons use modeled hourly forecasts.",
      retrieved_at: NOW,
    },
  };
}

describe("Route assessment and smart departure planner", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("completes route assessment workflow and displays chart + recommendation", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/planner");

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "r-0",
      durationMs: 3,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "nb-0",
      durationMs: 3,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "searchLocations")
      .mockResolvedValueOnce({
        status: 200,
        requestId: "loc-1",
        durationMs: 10,
        data: {
          query: "Chandigarh",
          provider: "openstreetmap-nominatim",
          results: [
            {
              display_name: "Chandigarh, India",
              latitude: 30.7333,
              longitude: 76.7794,
              place_type: "city",
              country_code: "in",
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        requestId: "loc-2",
        durationMs: 10,
        data: {
          query: "Panchkula",
          provider: "openstreetmap-nominatim",
          results: [
            {
              display_name: "Panchkula, India",
              latitude: 30.6942,
              longitude: 76.8606,
              place_type: "city",
              country_code: "in",
            },
          ],
        },
      });
    vi.spyOn(service, "fetchWeather").mockResolvedValue({
      status: 200,
      requestId: "wx-1",
      durationMs: 5,
      data: {
        coordinates: { latitude: 30.7333, longitude: 76.7794 },
        weather: null,
        hourly_forecast: [],
        air_quality: null,
        hourly_air_quality: [],
        observation_timestamp: NOW,
        retrieved_at: NOW,
        sources: {},
        data_availability: {
          temperature: false,
          relative_humidity: false,
          visibility: false,
          wind_speed: false,
          precipitation: false,
          hourly_weather_forecast: false,
          pm2_5: false,
          pm10: false,
          european_aqi: false,
          us_aqi: false,
          hourly_air_quality_forecast: false,
          missing_measurements: [],
        },
      },
    });
    vi.spyOn(service, "fetchRiskAssessment").mockRejectedValue(new ApiError("skip", { code: "x" }));
    vi.spyOn(service, "fetchRouteAssessment").mockResolvedValueOnce(sampleAssessment());
    vi.spyOn(service, "fetchRouteDepartureWindows").mockResolvedValueOnce(sampleWindows(true));

    render(<App />);

    const searchInputs = await screen.findAllByLabelText(/search for a location/i);
    const searchButtons = screen.getAllByRole("button", { name: /^search$/i });

    // Select Origin
    await user.type(searchInputs[0], "Chandigarh");
    await user.click(searchButtons[0]);
    await user.click(await screen.findByRole("button", { name: /chandigarh, india/i }));

    // Select Destination
    await user.type(searchInputs[1], "Panchkula");
    await user.click(searchButtons[1]);
    await user.click(await screen.findByRole("button", { name: /panchkula, india/i }));

    // Run route assessment
    await user.click(screen.getByRole("button", { name: /assess route & departure windows/i }));

    expect(await screen.findByText("11.45 km")).toBeInTheDocument();
    expect(screen.getByText(/low visibility forecast \(minimum 320 m\)/i)).toBeInTheDocument();
    expect(screen.getByText(/modeled environmental estimates/i)).toBeInTheDocument();
    expect(screen.getByText(/recommended departure window/i)).toBeInTheDocument();
    expect(screen.getByText(/minimum visibility improves to 8\.0 km/i)).toBeInTheDocument();
  });

  it("shows no reliable recommendation warning when coverage is inadequate", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "dhundhguard_selected_location_v1",
      JSON.stringify({
        latitude: 30.7333,
        longitude: 76.7794,
        label: "Chandigarh, India",
        source: "search",
      }),
    );
    window.history.pushState({}, "", "/planner");

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "r-0",
      durationMs: 3,
      data: { reports: [], total: 0, limit: 100, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchNearbyHazardReports").mockResolvedValue({
      status: 200,
      requestId: "nb-0",
      durationMs: 3,
      data: { reports: [], total: 0, limit: 50, offset: 0, has_more: false, storage: "sqlite", note: "" },
    });
    vi.spyOn(service, "fetchWeather").mockRejectedValue(new ApiError("skip", { code: "x" }));
    vi.spyOn(service, "fetchRiskAssessment").mockRejectedValue(new ApiError("skip", { code: "x" }));
    vi.spyOn(service, "searchLocations").mockResolvedValueOnce({
      status: 200,
      requestId: "loc-2",
      durationMs: 10,
      data: {
        query: "Panchkula",
        provider: "openstreetmap-nominatim",
        results: [
          {
            display_name: "Panchkula, India",
            latitude: 30.6942,
            longitude: 76.8606,
            place_type: "city",
            country_code: "in",
          },
        ],
      },
    });
    vi.spyOn(service, "fetchRouteAssessment").mockResolvedValueOnce(sampleAssessment());
    vi.spyOn(service, "fetchRouteDepartureWindows").mockResolvedValueOnce(sampleWindows(false));

    render(<App />);

    const searchInputs = await screen.findAllByLabelText(/search for a location/i);
    const searchButtons = screen.getAllByRole("button", { name: /^search$/i });
    await user.type(searchInputs[1], "Panchkula");
    await user.click(searchButtons[1]);
    await user.click(await screen.findByRole("button", { name: /panchkula, india/i }));

    await user.click(screen.getByRole("button", { name: /assess route & departure windows/i }));

    await waitFor(() => {
      expect(screen.getByText(/no reliable recommendation available/i)).toBeInTheDocument();
    });
    expect(
      screen.getByText(/no reliable departure recommendation can be made/i),
    ).toBeInTheDocument();
  });
});
