# DHUNDHGUARD — Three-Minute Hackathon Demo Script

> **Tip:** Open tabs ahead of time: `/` (Landing), `/dashboard`, `/risk`, `/planner`, `/reports`, `/map`. Select **New Delhi** or **Chandigarh** during rehearsal so live weather loads quickly.

---

### 0:00 – 0:25 | Problem Statement
**Show:** Landing Page (`/`)

**Say:**
> "Every winter, dense fog, freezing stretches, and severe air pollution catch commuters off guard. Most weather apps show a single temperature number for an entire city — they blur smog with fog, silently treat missing visibility as clear roads, and tell you nothing about the route you are actually about to drive."

---

### 0:25 – 0:50 | DHUNDHGUARD Introduction
**Show:** Scroll Landing Page briefly, then click **Get Started** → `/dashboard`

**Say:**
> "Meet **DHUNDHGUARD** — Confidence-Aware Winter Commute Safety Intelligence. It's a real, full-stack application backed by live Open-Meteo weather and air-quality APIs, OpenStreetMap geocoding, OSRM routing, and persistent hazard reporting — with zero hardcoded fallback readings."

---

### 0:50 – 1:20 | Live Weather & Risk Assessment
**Show:** On `/dashboard`, search **New Delhi** via Nominatim, select it, and point to live telemetry + Risk Score card.

**Say:**
> "Here we're pulling live Open-Meteo readings right now: temperature, horizontal visibility, humidity, wind, precipitation, and air quality — notice today New Delhi has moderate visibility alongside severe PM2.5 and European AQI. Clicking into **Risk Details** shows our deterministic engine evaluates **visibility** and **air quality** as strictly separate hazards, explains every factor and weight, and lists actionable precautions — while honestly noting the score is not officially certified."

---

### 1:20 – 1:50 | Independent Confidence Engine
**Show:** On `/risk`, highlight **Data Confidence Breakdown**, `Missing Data`, `Reasons for reduced confidence`, and the **Safety Notice**.

**Say:**
> "What makes DHUNDHGUARD confidence-aware is our independent **Data Confidence Engine**. It scores observation freshness, measurement completeness — weighting visibility highest — resolved model grid distance, forecast coverage, and community report freshness. If visibility is missing, it is **never** treated as good visibility and confidence is capped. And even at 92 out of 100, our notice is explicit: high confidence measures *data quality*, never a guarantee that a journey is safe."

---

### 1:50 – 2:20 | Route Assessment & Smart Departure Planner
**Show:** On `/planner`, select **New Delhi** → **Chandigarh**, click **Assess Route & Departure Windows**. Pan the Leaflet map markers and click bars in the **Departure Comparison Chart**.

**Say:**
> "Next, commuters enter an origin and destination. We generate the driving route via OSRM, sample bounded checkpoints along the polyline to stay respectful of API limits, and match hourly forecasts to each checkpoint's ETA. The map highlights each section's risk marker, and our risk summary emphasizes the worst sampled stretch so localized fog pockets aren't averaged away. Below, the departure chart compares risk bars against confidence diamonds — and only recommends a window when forecast coverage and confidence clear our minimum thresholds."

---

### 2:20 – 2:40 | Community Hazard Reporting
**Show:** On `/reports`, submit a `Dense Fog` report (or show an existing report), point out reliability badges (`Unverified` / `Corroborated (Unverified)` / `Duplicate` / `Expired`), then open `/map` and click the custom SVG marker.

**Say:**
> "Commuters can report dense fog, poor visibility, road blockages, accidents, waterlogging, or other winter hazards with **zero personal information stored**. The backend handles category expiration TTLs, duplicate detection, and independent corroboration, and keeps unverified reports explicitly distinct from confirmed closures or official weather data. Reports persist across restarts and immediately appear as distinct SVG markers on the interactive map."

---

### 2:40 – 3:00 | AWS Architecture & Impact
**Show:** Switch to `README.md` AWS Mermaid diagram (or `/status` health check).

**Say:**
> "For production, the exact same FastAPI backend runs on **AWS Lambda (`arm64`) with Mangum** behind **API Gateway HTTP API**, backed by **DynamoDB** on-demand tables with TTL, **EventBridge** scheduled cleanup every six hours, and **AWS Amplify** hosting the React frontend — serverless, cost-conscious, least-privilege IAM, and built to help winter commuters make clearer, safer decisions."
