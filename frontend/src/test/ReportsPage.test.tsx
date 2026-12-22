import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../components/LeafletMap", () => ({
  LeafletMap: ({
    reports = [],
  }: {
    reports?: { hazard_type: string; status: string }[];
  }) => (
    <div data-testid="leaflet-map">
      Markers: {reports.map((r) => `${r.hazard_type}:${r.status}`).join(", ")}
    </div>
  ),
}));

import { App } from "../App";
import * as service from "../services/dhundhguardService";

const SAMPLE_REPORT = {
  id: "rep-1",
  hazard_type: "accident" as const,
  severity: "high" as const,
  latitude: 28.6139,
  longitude: 77.209,
  location_label: "Ring Road",
  description: "Two vehicles stopped in left lane.",
  reported_at: "2026-12-20T12:00:00Z",
  expires_at: "2026-12-20T15:00:00Z",
  distance_km: null,
  age_minutes: 4,
  is_expired: false,
  is_duplicate: false,
  duplicate_of: null,
  corroboration_count: 1,
  status: "unverified" as const,
  authority_verified: false,
  reliability_weight: 1.0,
  reliability_notice: "Unverified community report — not a confirmed accident.",
};

describe("Community reports and map integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("submits a report and shows reliability status and unconfirmed caveat", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/reports");

    vi.spyOn(service, "fetchHazardReports")
      .mockResolvedValue({
        status: 200,
        requestId: "r-1",
        durationMs: 4,
        data: {
          reports: [SAMPLE_REPORT],
          total: 1,
          limit: 10,
          offset: 0,
          has_more: false,
          storage: "sqlite",
          note: "",
        },
      });
    vi.spyOn(service, "fetchHazardReportsSummary").mockResolvedValue({
      status: 200,
      requestId: "r-s",
      durationMs: 3,
      data: {
        total_in_scope: 1,
        active_independent_count: 1,
        corroborated_count: 0,
        unverified_count: 1,
        duplicate_count: 0,
        expired_count: 0,
        by_category: { accident: 1 },
        by_status: { unverified: 1, corroborated: 0, duplicate: 0, expired: 0 },
        average_age_minutes: 4,
        most_recent_reported_at: "2026-12-20T12:00:00Z",
        effective_reliability_weight: 1.0,
        radius_km: null,
        storage: "sqlite",
        notice: "",
      },
    });
    const submitSpy = vi.spyOn(service, "submitHazardReport").mockResolvedValueOnce({
      status: 201,
      requestId: "r-2",
      durationMs: 9,
      data: SAMPLE_REPORT,
    });

    render(<App />);

    const categorySelects = await screen.findAllByLabelText(/hazard category/i);
    await user.selectOptions(categorySelects[0], "accident");
    await user.type(screen.getByLabelText(/report latitude/i), "28.6139");
    await user.type(screen.getByLabelText(/report longitude/i), "77.209");
    await user.type(screen.getByLabelText(/description/i), "Two vehicles stopped in left lane.");
    await user.click(screen.getByRole("button", { name: /submit report/i }));

    await waitFor(() => expect(submitSpy).toHaveBeenCalledTimes(1));
    expect((await screen.findAllByText(/not a confirmed accident/i)).length).toBeGreaterThan(0);
    expect(screen.getByText("Two vehicles stopped in left lane.")).toBeInTheDocument();
  });

  it("passes category and reliability status markers to the interactive map", async () => {
    window.history.pushState({}, "", "/map");

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "r-map",
      durationMs: 4,
      data: {
        reports: [SAMPLE_REPORT],
        total: 1,
        limit: 100,
        offset: 0,
        has_more: false,
        storage: "sqlite",
        note: "",
      },
    });

    render(<App />);

    expect(await screen.findByTestId("leaflet-map")).toHaveTextContent("accident:unverified");
  });
});
