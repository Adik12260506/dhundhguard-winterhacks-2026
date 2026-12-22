import { motion } from "framer-motion";
import {
  ArrowRight,
  Clock,
  CloudFog,
  Compass,
  Map as MapIcon,
  ShieldCheck,
  Wind,
} from "lucide-react";
import { Link } from "react-router-dom";

const FEATURES = [
  {
    icon: CloudFog,
    title: "Live Weather & Visibility",
    description:
      "Pulls temperature, relative humidity, horizontal visibility, wind speed, precipitation, and hourly forecasts directly from Open-Meteo.",
  },
  {
    icon: Wind,
    title: "Separate Air Quality Analysis",
    description:
      "Tracks PM2.5, PM10, and European AQI as an independent respiratory exposure hazard — never conflated with road fog visibility.",
  },
  {
    icon: ShieldCheck,
    title: "Independent Confidence Scoring",
    description:
      "Evaluates observation freshness, missing fields, model grid distance, and community corroboration. Missing visibility is never treated as clear.",
  },
  {
    icon: Clock,
    title: "Departure Window Planner",
    description:
      "Scores upcoming hourly forecast slots and fetches OSRM driving routes so you can compare departure times with transparent data.",
  },
  {
    icon: Compass,
    title: "Community Hazard Reports",
    description:
      "Submit and review fog, black ice, waterlogging, or road closure reports persisted by the backend API and included in nearby risk assessments.",
  },
  {
    icon: MapIcon,
    title: "Interactive OpenStreetMap",
    description:
      "Click anywhere on the Leaflet map to query live conditions, inspect nearby community hazards, and visualize planned routes.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Choose Your Location",
    detail: "Search via OpenStreetMap Nominatim, use browser GPS with permission, click the map, or enter coordinates.",
  },
  {
    step: "02",
    title: "Analyze Live Risk & Confidence",
    detail: "Review deterministic winter risk factors alongside an independent data-quality confidence score and source timestamps.",
  },
  {
    step: "03",
    title: "Plan Departure & Share Hazards",
    detail: "Compare hourly departure windows, view precautions, and report local road conditions to inform other commuters.",
  },
];

export function LandingPage() {
  return (
    <div className="space-y-20 pb-12 pt-6">
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="mx-auto max-w-4xl text-center"
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-medium text-cyan-300">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Confidence-Aware Winter Commute Safety Intelligence
        </div>

        <h1 className="mt-6 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
          Travel smarter through winter fog, ice, and poor air.
        </h1>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          DHUNDHGUARD combines live Open-Meteo weather, visibility, and air quality telemetry with
          explainable risk scoring and an independent data confidence engine — showing what is
          known, what is missing, and when conditions improve.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to="/dashboard"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-6 py-3 text-sm font-semibold text-navy-950 transition hover:bg-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-300 sm:w-auto"
          >
            Get Started
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            to="/map"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-navy-700 bg-navy-900 px-6 py-3 text-sm font-medium text-slate-200 transition hover:border-cyan-500/40 hover:text-white sm:w-auto"
          >
            <MapIcon className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            Open Interactive Map
          </Link>
        </div>

        <p className="mt-6 text-xs text-slate-400">
          Live API-backed intelligence. Zero fabricated fallback readings. Heuristic scores are not
          officially certified.
        </p>
      </motion.section>

      <section aria-labelledby="features-heading" className="space-y-6">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">Capabilities</p>
          <h2 id="features-heading" className="mt-2 text-2xl font-semibold text-white sm:text-3xl">
            Built for transparent winter decisions
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <article
              key={title}
              className="rounded-xl border border-navy-700 bg-navy-900 p-5 transition hover:border-cyan-500/35"
            >
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="how-it-works-heading"
        className="rounded-2xl border border-navy-700 bg-navy-900 p-6 sm:p-8"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">How It Works</p>
            <h2 id="how-it-works-heading" className="mt-2 text-2xl font-semibold text-white">
              Three steps from location to risk assessment
            </h2>
          </div>
          <Link
            to="/status"
            className="text-xs font-medium text-cyan-300 underline decoration-cyan-500/40 underline-offset-4 hover:text-cyan-200"
          >
            Check live backend health
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map(({ step, title, detail }) => (
            <div key={step} className="rounded-xl border border-navy-800 bg-navy-950 p-5">
              <span className="font-mono text-xs font-semibold text-cyan-400">STEP {step}</span>
              <h3 className="mt-2 text-base font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{detail}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
