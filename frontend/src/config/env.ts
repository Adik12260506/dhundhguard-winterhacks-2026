export type LogLevel = "debug" | "info" | "warn" | "error";

const VALID_LOG_LEVELS = new Set<LogLevel>(["debug", "info", "warn", "error"]);

function parseLogLevel(raw: string | undefined): LogLevel {
  const normalized = raw?.trim().toLowerCase() as LogLevel | undefined;
  return normalized && VALID_LOG_LEVELS.has(normalized) ? normalized : "info";
}

function parseTimeoutMs(raw: string | undefined): number {
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 60_000) {
    return parsed;
  }
  return 8_000;
}

function normalizeBaseUrl(raw: string | undefined): string {
  const fallback = "http://127.0.0.1:8000";
  const value = (raw?.trim() || fallback).replace(/\/+$/, "");
  return value;
}

export const env = {
  appName: import.meta.env.VITE_APP_NAME?.trim() || "DHUNDHGUARD",
  apiBaseUrl: normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL),
  apiTimeoutMs: parseTimeoutMs(import.meta.env.VITE_API_TIMEOUT_MS),
  logLevel: parseLogLevel(import.meta.env.VITE_LOG_LEVEL),
  mode: import.meta.env.MODE,
} as const;
