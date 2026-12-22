import { motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";

import { env } from "../config/env";
import { ApiError } from "../services/apiClient";
import { HEALTH_ENDPOINT, fetchHealth } from "../services/healthService";
import type { HealthResponse } from "../types/api";

type CheckState =
  | { phase: "loading" }
  | {
      phase: "connected";
      health: HealthResponse;
      requestId: string | null;
      durationMs: number;
      checkedAt: string;
    }
  | {
      phase: "error";
      message: string;
      code: string;
      status: number | null;
      requestId: string | null;
      checkedAt: string;
    };

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

export function SystemStatusPage() {
  const [state, setState] = useState<CheckState>({ phase: "loading" });
  const activeControllerRef = useRef<AbortController | null>(null);

  const checkHealth = useCallback(async () => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    setState({ phase: "loading" });

    try {
      const result = await fetchHealth(controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      setState({
        phase: "connected",
        health: result.data,
        requestId: result.requestId,
        durationMs: result.durationMs,
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      if (error instanceof ApiError) {
        setState({
          phase: "error",
          message: error.message,
          code: error.code,
          status: error.status,
          requestId: error.requestId,
          checkedAt: new Date().toISOString(),
        });
        return;
      }
      setState({
        phase: "error",
        message: error instanceof Error ? error.message : "Unexpected health check failure.",
        code: "unknown_error",
        status: null,
        requestId: null,
        checkedAt: new Date().toISOString(),
      });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [checkHealth]);

  const badgeStyles =
    state.phase === "connected"
      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
      : state.phase === "error"
        ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
        : "border-cyan-500/35 bg-cyan-500/10 text-cyan-300";

  const dotStyles =
    state.phase === "connected"
      ? "bg-emerald-400"
      : state.phase === "error"
        ? "bg-rose-400"
        : "bg-cyan-400 animate-pulse";

  const badgeLabel =
    state.phase === "connected"
      ? "Backend Connected"
      : state.phase === "error"
        ? "Backend Unreachable"
        : "Checking Backend...";

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="mx-auto max-w-4xl space-y-6"
    >
      <div className="space-y-3">
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${badgeStyles}`}
          data-testid="health-badge"
        >
          <span className={`h-2 w-2 rounded-full ${dotStyles}`} aria-hidden="true" />
          {badgeLabel}
        </span>

        <h1 className="text-3xl font-semibold tracking-tight text-white">
          System Connectivity Status
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
          Live diagnostic check against the FastAPI backend health endpoint. No mock or cached
          fallback responses are displayed.
        </p>
      </div>

      <div className="rounded-xl border border-navy-700 bg-navy-900 p-6">
        <div className="flex flex-col gap-4 border-b border-navy-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Target Endpoint
            </p>
            <p className="mt-1 break-all font-mono text-sm text-cyan-300">
              GET {env.apiBaseUrl}
              {HEALTH_ENDPOINT}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={state.phase === "loading"}
            className="inline-flex items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 text-sm font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {state.phase === "loading" ? "Checking..." : "Recheck Health"}
          </button>
        </div>

        {state.phase === "loading" && (
          <div className="py-10 text-center text-sm text-slate-400" role="status">
            Contacting backend health endpoint...
          </div>
        )}

        {state.phase === "connected" && (
          <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">API Status</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-emerald-300">
                {state.health.status}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Version</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-white">
                {state.health.version}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Service</dt>
              <dd className="mt-1 text-sm text-slate-200">{state.health.service}</dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Environment</dt>
              <dd className="mt-1 font-mono text-sm text-slate-200">{state.health.environment}</dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Server Timestamp</dt>
              <dd className="mt-1 font-mono text-xs text-slate-300">
                {formatTimestamp(state.health.timestamp)}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Round-Trip Latency</dt>
              <dd className="mt-1 font-mono text-sm text-slate-200">{state.durationMs} ms</dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950 p-4 sm:col-span-2">
              <dt className="text-xs uppercase tracking-wider text-slate-400">Request ID</dt>
              <dd className="mt-1 break-all font-mono text-xs text-slate-300">
                {state.requestId ?? "Not returned by server"}
              </dd>
            </div>
          </dl>
        )}

        {state.phase === "error" && (
          <div
            role="alert"
            className="mt-6 space-y-2 rounded-lg border border-rose-500/35 bg-rose-500/10 p-4"
          >
            <p className="text-sm font-semibold text-rose-200">Health check failed</p>
            <p className="text-sm text-rose-100/90">{state.message}</p>
            <p className="font-mono text-xs text-rose-200/80">
              code={state.code}
              {state.status !== null ? ` • status=${state.status}` : ""}
              {state.requestId ? ` • request_id=${state.requestId}` : ""}
            </p>
          </div>
        )}
      </div>
    </motion.section>
  );
}
