# DHUNDHGUARD — Privacy & Data Handling Policy

DHUNDHGUARD is designed with strict data minimization for winter commute decision support.

## 1. Camera Images (FogVision)
- **User-initiated only:** Camera access via `navigator.mediaDevices.getUserMedia()` is requested solely after you click **Open FogVision** (or **Retake** / **Switch Camera**).
- **Immediate cleanup:** All camera tracks are stopped immediately after capturing a frame, when closing FogVision, or when navigating away from the page.
- **Local-only processing:** Frames are analyzed directly in your browser using HTML `<canvas>` pixel statistics. Images are **never uploaded, transmitted, or stored** on backend servers or cloud storage.
- **Memory-only summary:** Only the numeric heuristic summary (e.g., brightness, contrast, haze index) is held in React memory so **SafeRoute Fusion** can display it during the current session. Refreshing or clearing the image removes it.

## 2. Location & GPS Coordinates (LiveSense)
- **User-initiated, one-shot only:** Browser GPS (`navigator.geolocation.getCurrentPosition()`) is called only after you click **Use My Location** or **Refresh Location**. Continuous background tracking (`watchPosition`) is never used.
- **No persistent storage:** GPS fixes (`latitude`, `longitude`, `accuracyMeters`, `timestamp`) are held strictly in memory and are **never saved to `localStorage` or the backend database**.
- **Required transit only:** Coordinates are sent transiently to DHUNDHGUARD API endpoints only to retrieve weather, air quality, routes, or nearby hazard reports requested by you.
- **Manual fallback:** You can decline GPS permission and use city search or manual coordinates instead.

## 3. Community Hazard Reports
- **No personal information:** The submission schema (`HazardReportCreate`) strictly forbids unknown fields (`extra="forbid"`). Names, emails, phone numbers, account IDs, and device identifiers are not collected or stored.
- **Automatic expiration:** Reports carry category-specific expiration windows (3–8 hours) and are purged from active risk views on expiry and deleted periodically by scheduled cleanup (and DynamoDB TTL in AWS).
- **Unverified status:** All community reports are displayed explicitly as unverified crowd submissions and are never presented as confirmed accidents or road closures.

## 4. Browser Local Storage
Only two non-sensitive client preferences are stored in `localStorage`:
- `dhundhguard_selected_location_v1` — **only** for manually searched places or manually entered coordinates (never for GPS fixes).
- `dhundhguard_onboarding_dismissed_v1` — boolean `"1"` indicating the optional onboarding guide was dismissed.

## 5. Third-Party Open-Data Services
When you request location, weather, or route intelligence, the backend queries:
- **Open-Meteo Weather & Air Quality APIs** (coordinates only)
- **OpenStreetMap Nominatim** (search query text)
- **OSRM Routing API** (origin/destination coordinates)

No camera images or personal identifiers are ever shared with third-party providers.
