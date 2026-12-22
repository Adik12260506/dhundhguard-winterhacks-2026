import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  SwitchCamera,
  Trash2,
  X,
} from "lucide-react";

import {
  analyzeCanvasElement,
  labelForHazeClassification,
  validateCaptureDimensionsAndSize,
  type FogVisionAnalysisResult,
} from "../utils/fogVisionAnalysis";
import { formatVisibility } from "../utils/formatters";

interface FogVisionPanelProps {
  weatherVisibilityM: number | null | undefined;
  weatherObservationTime?: string | null;
  onAnalysisChange?: (result: FogVisionAnalysisResult | null) => void;
}

type FacingMode = "environment" | "user";
type CameraPhase = "idle" | "requesting" | "live" | "captured" | "error";

function isLocalhostHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function mapCameraError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Enable camera access in your browser site settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera device was found on this system.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera is already in use by another application or could not start its stream.";
  }
  if (name === "OverconstrainedError") {
    return "Requested camera mode is not supported by this device.";
  }
  return err instanceof Error
    ? `Unable to access camera (${err.message}).`
    : "Unable to access camera stream.";
}

function buildComparisonNote(
  analysis: FogVisionAnalysisResult,
  weatherVisibilityM: number | null | undefined,
): string {
  if (analysis.status === "inconclusive") {
    return "Camera analysis was inconclusive, so no visual comparison can be drawn against Open-Meteo visibility.";
  }
  if (weatherVisibilityM === null || weatherVisibilityM === undefined) {
    return "Open-Meteo visibility is unavailable for this location. Camera haze indicator alone cannot confirm road visibility in metres.";
  }

  const weatherReduced = weatherVisibilityM <= 2000;
  const cameraElevated = (analysis.hazeIndicator ?? 0) >= 48;

  if (weatherReduced && cameraElevated) {
    return "Both signals suggest reduced visual clarity. Camera indicators are still unvalidated heuristics — confirm road sightlines directly.";
  }
  if (!weatherReduced && cameraElevated) {
    return "Weather model reports higher visibility while the camera image shows elevated haze/low contrast. Check for localized fog, windshield film, or glare.";
  }
  if (weatherReduced && !cameraElevated) {
    return "Weather model reports reduced visibility while the captured image shows lower visual haze. Cameras can misjudge distance or miss distant fog banks — rely on caution.";
  }
  return "Both signals show relatively clearer visual conditions right now; continue monitoring as winter fog can form quickly.";
}

export function FogVisionPanel({
  weatherVisibilityM,
  weatherObservationTime,
  onAnalysisChange,
}: FogVisionPanelProps) {
  const [phase, setPhase] = useState<CameraPhase>("idle");
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedMeta, setCapturedMeta] = useState<{
    width: number;
    height: number;
    bytes: number;
  } | null>(null);
  const [analysis, setAnalysis] = useState<FogVisionAnalysisResult | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mountedRef = useRef(true);

  const stopAllTracks = useCallback(() => {
    const activeStream = streamRef.current;
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Ensure camera tracks always stop on unmount or route navigation.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopAllTracks();
    };
  }, [stopAllTracks]);

  const startCamera = useCallback(
    async (requestedFacing: FacingMode) => {
      setErrorMessage(null);
      setAnalysis(null);
      stopAllTracks();

      const secure =
        typeof window !== "undefined" &&
        (window.isSecureContext || isLocalhostHost(window.location.hostname));
      if (!secure) {
        setPhase("error");
        setErrorMessage(
          "Camera access requires a secure context (HTTPS or localhost). Open DHUNDHGUARD over HTTPS to use FogVision.",
        );
        return;
      }

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        setPhase("error");
        setErrorMessage(
          "This browser does not support camera capture via navigator.mediaDevices.getUserMedia().",
        );
        return;
      }

      setPhase("requesting");

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });

        if (!mountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        setFacingMode(requestedFacing);
        setPhase("live");

        // Attach stream safely once video element is rendered.
        window.requestAnimationFrame(() => {
          if (videoRef.current && streamRef.current === stream) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play?.().catch(() => {
              // Autoplay rejection handled cleanly if user triggers playback.
            });
          }
        });

        // Detect whether multiple video cameras exist for front/rear switch.
        if (typeof navigator.mediaDevices.enumerateDevices === "function") {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = devices.filter((d) => d.kind === "videoinput");
            if (mountedRef.current) {
              setCanSwitchCamera(videoInputs.length > 1);
            }
          } catch {
            // Leave switch hidden if device enumeration is unavailable.
          }
        }
      } catch (err) {
        if (!mountedRef.current) {
          return;
        }
        stopAllTracks();
        setPhase("error");
        setErrorMessage(mapCameraError(err));
      }
    },
    [stopAllTracks],
  );

  function handleOpenFogVision() {
    void startCamera(facingMode);
  }

  function handleCloseFogVision() {
    stopAllTracks();
    setCapturedUrl(null);
    setCapturedMeta(null);
    setAnalysis(null);
    setErrorMessage(null);
    setPhase("idle");
  }

  function handleSwitchCamera() {
    const nextFacing: FacingMode = facingMode === "environment" ? "user" : "environment";
    void startCamera(nextFacing);
  }

  function handleCaptureFrame() {
    const video = videoRef.current;
    if (!video || !streamRef.current) {
      setErrorMessage("Live camera stream is not ready yet.");
      return;
    }

    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const canvas = captureCanvasRef.current ?? document.createElement("canvas");
    captureCanvasRef.current = canvas;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setErrorMessage("Canvas 2D context is unavailable in this browser.");
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    const estimatedBytes = Math.round(((dataUrl.split(",")[1] ?? "").length * 3) / 4);

    const validation = validateCaptureDimensionsAndSize(width, height, estimatedBytes);
    if (!validation.valid) {
      setErrorMessage(validation.error ?? "Captured image failed validation.");
      return;
    }

    // Stop camera tracks immediately after capture to protect privacy and battery.
    stopAllTracks();
    setCapturedUrl(dataUrl);
    setCapturedMeta({ width, height, bytes: estimatedBytes });
    setAnalysis(null);
    setErrorMessage(null);
    setPhase("captured");
  }

  function handleAnalyze() {
    const canvas = captureCanvasRef.current;
    if (!canvas || !capturedUrl) {
      setErrorMessage("Capture an image before running analysis.");
      return;
    }
    try {
      const result = analyzeCanvasElement(canvas);
      setAnalysis(result);
      onAnalysisChange?.(result);
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to analyze captured image.");
    }
  }

  function handleRetake() {
    setCapturedUrl(null);
    setCapturedMeta(null);
    setAnalysis(null);
    void startCamera(facingMode);
  }

  function handleClearImage() {
    setCapturedUrl(null);
    setCapturedMeta(null);
    setAnalysis(null);
    onAnalysisChange?.(null);
    setErrorMessage(null);
    captureCanvasRef.current = null;
    setPhase("idle");
  }

  return (
    <section
      aria-labelledby="fogvision-heading"
      className="rounded-xl border border-navy-700 bg-navy-900 p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 border-b border-navy-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
              <Camera className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 id="fogvision-heading" className="text-base font-semibold text-white">
              FOGVISION — Visual Fog Intelligence
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            On-device browser camera check. Processed strictly locally — images are never uploaded
            or saved by default.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {phase === "idle" || phase === "error" ? (
            <button
              type="button"
              onClick={handleOpenFogVision}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-navy-950 transition hover:bg-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-300"
            >
              <Camera className="h-3.5 w-3.5" />
              Open FogVision
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCloseFogVision}
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-rose-500/40 hover:text-rose-200"
            >
              <X className="h-3.5 w-3.5" />
              Close FogVision
            </button>
          )}
        </div>
      </div>

      {/* Hidden reusable capture canvas */}
      <canvas ref={captureCanvasRef} className="hidden" aria-hidden="true" />

      {errorMessage && (
        <div
          role="alert"
          className="space-y-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-100"
        >
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMessage}</span>
          </p>
          {errorMessage.toLowerCase().includes("denied") && (
            <p className="pl-6 text-[11px] text-rose-200/85">
              Recovery: Click the lock/settings icon in your browser address bar → set Camera to
              Allow → reload or click Open FogVision again.
            </p>
          )}
        </div>
      )}

      {phase === "idle" && (
        <div className="rounded-xl border border-dashed border-navy-700 bg-navy-950/60 p-6 text-center">
          <Camera className="mx-auto h-7 w-7 text-cyan-400/70" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-200">Camera is off</p>
          <p className="mx-auto mt-1 max-w-lg text-xs text-slate-400">
            Click <span className="font-semibold text-cyan-300">Open FogVision</span> to request
            permission, capture a live road photo, and evaluate brightness, contrast, edge
            strength, and haze degradation locally.
          </p>
        </div>
      )}

      {phase === "requesting" && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 rounded-xl border border-navy-700 bg-navy-950 py-10 text-sm text-cyan-300"
        >
          <RefreshCw className="h-4 w-4 animate-spin" />
          Requesting camera permission...
        </div>
      )}

      {phase === "live" && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-cyan-500/30 bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              data-testid="fogvision-video"
              className="mx-auto max-h-[380px] w-full object-contain"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-emerald-300">
              Live Camera • {facingMode === "environment" ? "Rear preferred" : "Front"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {canSwitchCamera && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
                >
                  <SwitchCamera className="h-3.5 w-3.5" />
                  Switch Camera
                </button>
              )}
              <button
                type="button"
                onClick={handleCaptureFrame}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-navy-950 hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <Camera className="h-3.5 w-3.5" />
                Capture Frame
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === "captured" && capturedUrl && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
              <img
                src={capturedUrl}
                alt="Captured road preview for local FogVision analysis"
                className="mx-auto max-h-[340px] w-full object-contain"
              />
            </div>

            {capturedMeta && (
              <p className="font-mono text-[11px] text-slate-400">
                Captured locally: {capturedMeta.width}×{capturedMeta.height}px •{" "}
                {(capturedMeta.bytes / 1024).toFixed(0)} KB • Camera stream stopped
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAnalyze}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-navy-950 hover:bg-cyan-400"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Analyse Image
              </button>
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleClearImage}
                className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Image
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {!analysis && (
              <div className="flex h-full flex-col justify-center rounded-xl border border-dashed border-navy-700 bg-navy-950/60 p-6 text-center">
                <Sparkles className="mx-auto h-6 w-6 text-cyan-400/70" />
                <p className="mt-2 text-sm font-medium text-slate-200">Frame ready for analysis</p>
                <p className="mt-1 text-xs text-slate-400">
                  Click <span className="font-semibold text-cyan-300">Analyse Image</span> to run
                  local brightness, contrast, edge, and blur checks.
                </p>
              </div>
            )}

            {analysis && (
              <div className="space-y-3 rounded-xl border border-navy-700 bg-navy-950 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-slate-400">
                      Heuristic Visual Haze Indicator
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-white">
                      {labelForHazeClassification(analysis.hazeClassification)}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 font-mono text-xs font-semibold ${
                      analysis.status === "inconclusive"
                        ? "border-amber-400/40 bg-amber-500/10 text-amber-200"
                        : "border-cyan-400/40 bg-cyan-500/10 text-cyan-200"
                    }`}
                  >
                    {analysis.status === "inconclusive"
                      ? "Inconclusive"
                      : `${analysis.hazeIndicator?.toFixed(1)}/100`}
                  </span>
                </div>

                {analysis.inconclusiveReason && (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100"
                  >
                    {analysis.inconclusiveReason}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-navy-800 bg-navy-900 p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Quality</p>
                    <p className="mt-0.5 font-mono font-semibold capitalize text-white">
                      {analysis.imageQuality}
                    </p>
                  </div>
                  <div className="rounded-lg border border-navy-800 bg-navy-900 p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Confidence</p>
                    <p className="mt-0.5 font-mono font-semibold text-cyan-300">
                      {analysis.analysisConfidence.toFixed(0)}%
                    </p>
                  </div>
                  <div className="rounded-lg border border-navy-800 bg-navy-900 p-2.5">
                    <p className="text-[10px] uppercase text-slate-400">Brightness</p>
                    <p className="mt-0.5 font-mono font-semibold text-white">
                      {analysis.metrics.meanBrightness.toFixed(0)}/255
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-slate-300">
                  <span>Local contrast: {analysis.metrics.localContrast.toFixed(1)}</span>
                  <span>Edge strength: {analysis.metrics.edgeStrength.toFixed(1)}</span>
                  <span>Dynamic range: {analysis.metrics.dynamicRange}/255</span>
                  <span>Sharpness var: {analysis.metrics.sharpnessVariance.toFixed(0)}</span>
                </div>

                {/* Strict separation: Camera Indicator vs Official Weather Visibility */}
                <div className="rounded-lg border border-navy-700 bg-navy-900 p-3 text-xs space-y-1.5">
                  <p className="flex items-center gap-1.5 font-semibold text-white">
                    <Eye className="h-3.5 w-3.5 text-cyan-400" />
                    Weather vs. Camera Comparison (Kept Separate)
                  </p>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                    <div>
                      <span className="text-slate-400">Open-Meteo visibility:</span>{" "}
                      <span className="text-white">{formatVisibility(weatherVisibilityM)}</span>
                      {weatherObservationTime && (
                        <span className="block text-[10px] text-slate-500">Official model</span>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-400">FogVision haze index:</span>{" "}
                      <span className="text-cyan-300">
                        {analysis.hazeIndicator !== null
                          ? `${analysis.hazeIndicator.toFixed(1)}/100`
                          : "Inconclusive"}
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        Heuristic (no metres)
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-300">
                    {buildComparisonNote(analysis, weatherVisibilityM)}
                  </p>
                </div>

                <ul className="space-y-1 text-xs text-slate-300">
                  {analysis.detectedCharacteristics.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1 rounded-lg border border-navy-800 bg-navy-900/70 p-3 text-[11px] text-slate-400">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-300">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                    Limitations
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {analysis.limitations.map((lim) => (
                      <li key={lim}>{lim}</li>
                    ))}
                  </ul>
                  <p className="flex items-start gap-1 pt-1 text-[10px] text-slate-500">
                    <Info className="mt-0.5 h-3 w-3 shrink-0" />
                    Camera-derived indicators are never merged into official weather observations.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
