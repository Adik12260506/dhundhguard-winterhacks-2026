import type { ApiResult, HealthResponse } from "../types/api";
import { ApiError, apiRequest } from "./apiClient";

export const HEALTH_ENDPOINT = "/api/v1/health";

function isValidHealthResponse(data: unknown): data is HealthResponse {
  if (typeof data !== "object" || data === null) {
    return false;
  }
  const candidate = data as Record<string, unknown>;
  return (
    candidate.status === "ok" &&
    typeof candidate.service === "string" &&
    typeof candidate.version === "string" &&
    typeof candidate.environment === "string" &&
    typeof candidate.timestamp === "string"
  );
}

export async function fetchHealth(signal?: AbortSignal): Promise<ApiResult<HealthResponse>> {
  const result = await apiRequest<unknown>(HEALTH_ENDPOINT, { signal });
  if (!isValidHealthResponse(result.data)) {
    throw new ApiError("Health endpoint returned an unexpected response schema.", {
      code: "invalid_health_payload",
      status: result.status,
      requestId: result.requestId,
    });
  }
  return {
    ...result,
    data: result.data,
  };
}
