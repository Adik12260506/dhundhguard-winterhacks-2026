import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App";
import * as service from "../services/dhundhguardService";

describe("SafeRouteFusionPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
  });

  it("renders fusion outputs, all 5 evidence sources, and expands Why this result?", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/fusion");

    vi.spyOn(service, "fetchHazardReports").mockResolvedValue({
      status: 200,
      requestId: "r-0",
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

    expect(
      await screen.findByRole("heading", { name: /multi-source environmental intelligence/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Weather API (Open-Meteo)")).toBeInTheDocument();
    expect(screen.getByText("Air Quality API (Open-Meteo)")).toBeInTheDocument();
    expect(screen.getByText("Camera Analysis (FogVision)")).toBeInTheDocument();
    expect(screen.getByText("GPS / Location (LiveSense)")).toBeInTheDocument();
    expect(screen.getByText("Community Reports (Unverified)")).toBeInTheDocument();
    expect(screen.getByText(/never certifies or labels a route safe/i)).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /why this result\?/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/evaluated 0 of 5 input sources/i)).toBeInTheDocument();
  });
});
