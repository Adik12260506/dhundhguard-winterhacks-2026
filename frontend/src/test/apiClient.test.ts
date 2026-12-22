import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiRequest } from "../services/apiClient";

describe("apiRequest", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns parsed JSON payload and request metadata on success", async () => {
    const payload = { status: "ok", version: "0.1.0" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-Request-ID": "req-123",
        },
      }),
    );

    const result = await apiRequest<typeof payload>("/api/v1/health");

    expect(result.status).toBe(200);
    expect(result.data).toEqual(payload);
    expect(result.requestId).toBe("req-123");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("parses FastAPI error envelopes into ApiError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: "http_404",
            message: "Not Found",
            request_id: "req-404",
          },
        }),
        {
          status: 404,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": "req-404",
          },
        },
      ),
    );

    await expect(apiRequest("/api/v1/missing")).rejects.toMatchObject({
      name: "ApiError",
      code: "http_404",
      message: "Not Found",
      status: 404,
      requestId: "req-404",
    });
  });

  it("wraps fetch rejections into ApiError with network_error code", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    try {
      await apiRequest("/api/v1/health");
      expect.fail("Expected apiRequest to throw ApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe("network_error");
      expect((error as ApiError).message).toContain("Failed to fetch");
    }
  });
});
