import { env } from "../config/env";
import type { ApiErrorEnvelope, ApiResult } from "../types/api";
import { logger } from "../utils/logger";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly requestId: string | null;
  readonly details: unknown;

  constructor(
    message: string,
    options: {
      code: string;
      status?: number | null;
      requestId?: string | null;
      details?: unknown;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.code = options.code;
    this.status = options.status ?? null;
    this.requestId = options.requestId ?? null;
    this.details = options.details;
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function isErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return false;
  }
  const inner = (payload as { error: unknown }).error;
  return (
    typeof inner === "object" &&
    inner !== null &&
    "code" in inner &&
    typeof (inner as { code: unknown }).code === "string" &&
    "message" in inner &&
    typeof (inner as { message: unknown }).message === "string"
  );
}

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${env.apiBaseUrl}${normalizedPath}`;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const method = options.method ?? "GET";
  const url = buildUrl(path);
  const timeoutMs = options.timeoutMs ?? env.apiTimeoutMs;

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new ApiError("Request was cancelled.", { code: "request_aborted" });
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const start = performance.now();

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...options.headers,
    };
    const hasBody = options.body !== undefined;
    if (hasBody && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      method,
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const durationMs = Math.round(performance.now() - start);
    const requestId = response.headers.get("X-Request-ID");

    const contentType = response.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    const payload: unknown = isJson ? await response.json().catch(() => null) : null;

    if (!response.ok) {
      const apiError = isErrorEnvelope(payload)
        ? new ApiError(payload.error.message, {
            code: payload.error.code,
            status: response.status,
            requestId: payload.error.request_id ?? requestId,
            details: payload.error.details,
          })
        : new ApiError(`Request failed with HTTP ${response.status}`, {
            code: `http_${response.status}`,
            status: response.status,
            requestId,
          });

      logger.warn("API request returned error status", {
        method,
        url,
        status: response.status,
        code: apiError.code,
        requestId: apiError.requestId,
        durationMs,
      });
      throw apiError;
    }

    if (!isJson || payload === null) {
      throw new ApiError("API returned an invalid JSON response.", {
        code: "invalid_response",
        status: response.status,
        requestId,
      });
    }

    logger.debug("API request succeeded", { method, url, status: response.status, durationMs, requestId });

    return {
      data: payload as T,
      requestId,
      durationMs,
      status: response.status,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (timedOut) {
      logger.error("API request timed out", { method, url, timeoutMs });
      throw new ApiError(`Request timed out after ${timeoutMs} ms.`, {
        code: "timeout",
      });
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("Request was cancelled.", { code: "request_aborted" });
    }
    const message =
      error instanceof Error ? error.message : "Unable to reach the backend API.";
    logger.error("API network error", { method, url, message });
    throw new ApiError(`Unable to reach backend API (${message}).`, {
      code: "network_error",
    });
  } finally {
    window.clearTimeout(timerId);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}
