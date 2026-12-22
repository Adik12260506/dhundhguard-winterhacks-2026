import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionConfig } from "framer-motion";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SystemStatusPage } from "../pages/SystemStatusPage";
import { ApiError } from "../services/apiClient";
import * as healthService from "../services/healthService";

function renderPage() {
  return render(
    <MotionConfig reducedMotion="always">
      <SystemStatusPage />
    </MotionConfig>,
  );
}

describe("SystemStatusPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("displays connected backend health details on success", async () => {
    vi.spyOn(healthService, "fetchHealth").mockResolvedValueOnce({
      status: 200,
      requestId: "req-ok-1",
      durationMs: 12,
      data: {
        status: "ok",
        service: "DHUNDHGUARD API",
        version: "0.1.0",
        environment: "test",
        timestamp: "2026-12-20T09:00:00Z",
      },
    });

    renderPage();

    expect(await screen.findByText("Backend Connected")).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    expect(screen.getByText("DHUNDHGUARD API")).toBeInTheDocument();
    expect(screen.getByText("test")).toBeInTheDocument();
    expect(screen.getByText("12 ms")).toBeInTheDocument();
    expect(screen.getByText("req-ok-1")).toBeInTheDocument();
  });

  it("displays error state and retries when Recheck Health is clicked", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(healthService, "fetchHealth")
      .mockRejectedValueOnce(
        new ApiError("Unable to reach backend API (Failed to fetch).", {
          code: "network_error",
        }),
      )
      .mockResolvedValueOnce({
        status: 200,
        requestId: "req-retry-2",
        durationMs: 9,
        data: {
          status: "ok",
          service: "DHUNDHGUARD API",
          version: "0.1.0",
          environment: "development",
          timestamp: "2026-12-20T09:01:00Z",
        },
      });

    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to reach backend API (Failed to fetch).",
    );
    expect(screen.getByText("Backend Unreachable")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Recheck Health" }));

    await waitFor(() => {
      expect(screen.getByText("Backend Connected")).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText("req-retry-2")).toBeInTheDocument();
  });
});
