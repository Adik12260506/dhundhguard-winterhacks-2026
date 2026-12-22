import { useState } from "react";
import { Camera, Crosshair, ShieldCheck, X } from "lucide-react";

const ONBOARDING_STORAGE_KEY = "dhundhguard_onboarding_dismissed_v1";

function loadDismissed(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

interface OnboardingBannerProps {
  onFocusLocation: () => void;
  onFocusCamera: () => void;
}

export function OnboardingBanner({ onFocusLocation, onFocusCamera }: OnboardingBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => loadDismissed());

  if (dismissed) {
    return null;
  }

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // Ignore private browsing / quota errors.
    }
  }

  return (
    <section
      aria-label="Privacy and permissions onboarding"
      className="rounded-xl border border-cyan-500/30 bg-navy-900 p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            Optional Device Permissions — You Stay in Control
          </p>
          <p className="max-w-3xl text-xs leading-relaxed text-slate-300">
            DHUNDHGUARD never activates your GPS or camera silently. Both permissions are optional
            and can also be skipped using city search or manual coordinates.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss onboarding guide"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-navy-700 bg-navy-950 text-slate-400 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-navy-800 bg-navy-950 p-3.5 text-xs">
          <p className="font-semibold text-white">Why Location (LiveSense) is requested</p>
          <p className="mt-1 text-slate-400">
            One-shot coordinates fetch weather, air quality, and nearby road hazards for your spot.
            No continuous tracking and no GPS coordinates saved to the database.
          </p>
          <button
            type="button"
            onClick={() => {
              onFocusLocation();
              handleDismiss();
            }}
            className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Go to Location Controls
          </button>
        </div>

        <div className="rounded-lg border border-navy-800 bg-navy-950 p-3.5 text-xs">
          <p className="font-semibold text-white">Why Camera (FogVision) is requested</p>
          <p className="mt-1 text-slate-400">
            Captures a single road frame to compute local brightness, contrast, and blur indicators.
            Processed strictly in your browser — never uploaded or saved by default.
          </p>
          <button
            type="button"
            onClick={() => {
              onFocusCamera();
              handleDismiss();
            }}
            className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <Camera className="h-3.5 w-3.5" />
            Go to FogVision Controls
          </button>
        </div>
      </div>

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={handleDismiss}
          className="text-xs font-medium text-slate-400 underline decoration-slate-600 underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          Continue without permissions
        </button>
      </div>
    </section>
  );
}
