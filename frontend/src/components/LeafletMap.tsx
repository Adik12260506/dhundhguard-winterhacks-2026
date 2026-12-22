import { useEffect, useRef } from "react";
import L from "leaflet";

import type {
  HazardReportRecord,
  HazardType,
  RiskCategory,
  RouteSamplePoint,
  SelectedLocation,
} from "../types/api";
import {
  colorForHazardType,
  formatDateTime,
  formatVisibility,
  labelForHazardType,
  labelForReportStatus,
  labelForRisk,
} from "../utils/formatters";

interface LeafletMapProps {
  center?: [number, number];
  zoom?: number;
  selectedLocation?: SelectedLocation | null;
  selectedSummary?: string;
  reports?: HazardReportRecord[];
  routeGeometry?: [number, number][];
  routeSamples?: RouteSamplePoint[];
  onPickCoordinates?: (lat: number, lon: number) => void;
  heightClass?: string;
}

const DEFAULT_CENTER: [number, number] = [28.6139, 77.209];

function colorForRiskCategory(category: RiskCategory): string {
  switch (category) {
    case "low":
      return "#34d399";
    case "moderate":
      return "#38bdf8";
    case "elevated":
      return "#fbbf24";
    case "high":
      return "#fb923c";
    case "severe":
      return "#fb7185";
    case "insufficient_data":
      return "#94a3b8";
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildCategoryMarkerIcon(hazardType: HazardType, faded: boolean): L.DivIcon {
  const color = colorForHazardType(hazardType);
  const opacity = faded ? "0.45" : "1";

  const glyphSvg: Record<HazardType, string> = {
    dense_fog:
      '<circle cx="14" cy="14" r="11" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.5"/><path d="M8 12h12M7 16h14M10 19h8" stroke="' +
      color +
      '" stroke-width="1.8" stroke-linecap="round"/>',
    poor_visibility:
      '<rect x="4" y="4" width="20" height="20" rx="5" transform="rotate(45 14 14)" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.2"/><circle cx="14" cy="14" r="3" fill="' +
      color +
      '"/>',
    road_blockage:
      '<polygon points="9,3 19,3 25,9 25,19 19,25 9,25 3,19 3,9" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.3"/><path d="M9 14h10" stroke="' +
      color +
      '" stroke-width="2.6" stroke-linecap="round"/>',
    accident:
      '<polygon points="14,3 25,23 3,23" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.3" stroke-linejoin="round"/><path d="M14 10v6" stroke="' +
      color +
      '" stroke-width="2.2" stroke-linecap="round"/><circle cx="14" cy="19.5" r="1.2" fill="' +
      color +
      '"/>',
    waterlogging:
      '<rect x="4" y="4" width="20" height="20" rx="4" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.3"/><path d="M14 8c2.6 3.3 4.2 5.4 4.2 7.2a4.2 4.2 0 1 1-8.4 0C9.8 13.4 11.4 11.3 14 8z" fill="' +
      color +
      '"/>',
    other_winter_hazard:
      '<circle cx="14" cy="14" r="11" fill="#0d1526" stroke="' +
      color +
      '" stroke-width="2.3" stroke-dasharray="4 2"/><path d="M14 8v12M8 14h12" stroke="' +
      color +
      '" stroke-width="2" stroke-linecap="round"/>',
  };

  return L.divIcon({
    className: "dhundhguard-hazard-marker",
    html: `<svg width="28" height="28" viewBox="0 0 28 28" style="opacity:${opacity};filter:drop-shadow(0 2px 4px rgba(0,0,0,0.65));">${glyphSvg[hazardType]}</svg>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

export function LeafletMap({
  center,
  zoom = 10,
  selectedLocation,
  selectedSummary,
  reports = [],
  routeGeometry = [],
  routeSamples = [],
  onPickCoordinates,
  heightClass = "h-[460px]",
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPickCoordinates);
  onPickRef.current = onPickCoordinates;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const initialCenter: [number, number] = selectedLocation
      ? [selectedLocation.latitude, selectedLocation.longitude]
      : center ?? DEFAULT_CENTER;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    const overlayGroup = L.layerGroup().addTo(map);
    overlayLayerRef.current = overlayGroup;
    mapRef.current = map;

    map.on("click", (event: L.LeafletMouseEvent) => {
      if (onPickRef.current) {
        onPickRef.current(
          Number(event.latlng.lat.toFixed(5)),
          Number(event.latlng.lng.toFixed(5)),
        );
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      overlayLayerRef.current = null;
    };
    // Initialize map once; overlays and view update in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = overlayLayerRef.current;
    if (!map || !layer) {
      return;
    }

    layer.clearLayers();

    if (routeGeometry.length > 1) {
      const polyline = L.polyline(routeGeometry, {
        color: "#22d3ee",
        weight: 4,
        opacity: 0.9,
      }).addTo(layer);
      map.fitBounds(polyline.getBounds(), { padding: [36, 36] });
    } else if (selectedLocation) {
      map.setView([selectedLocation.latitude, selectedLocation.longitude], Math.max(map.getZoom(), 10));
    }

    if (selectedLocation && routeSamples.length === 0) {
      const isGps = selectedLocation.source === "geolocation";
      if (isGps && selectedLocation.accuracyMeters && selectedLocation.accuracyMeters > 0) {
        L.circle([selectedLocation.latitude, selectedLocation.longitude], {
          radius: selectedLocation.accuracyMeters,
          color: "#38bdf8",
          weight: 1.5,
          fillColor: "#22d3ee",
          fillOpacity: 0.14,
          dashArray: "4 4",
        }).addTo(layer);
      }

      const marker = L.circleMarker([selectedLocation.latitude, selectedLocation.longitude], {
        radius: isGps ? 10 : 9,
        color: "#ecfeff",
        weight: isGps ? 3 : 2,
        fillColor: isGps ? "#06b6d4" : "#22d3ee",
        fillOpacity: 0.95,
      }).addTo(layer);

      const accuracyLine =
        selectedLocation.accuracyMeters !== undefined
          ? `<div style="font-family:monospace;font-size:11px;color:#7dd3fc;margin-top:2px;">Accuracy: ±${Math.round(selectedLocation.accuracyMeters)} m (estimate)</div>`
          : "";
      const safeSummary = selectedSummary
        ? `<div style="margin-top:4px;font-size:12px;color:#cbd5e1;">${escapeHtml(selectedSummary)}</div>`
        : "";
      marker.bindPopup(
        `<div style="min-width:170px;">
          <div style="font-weight:600;color:#ffffff;font-size:13px;">${escapeHtml(selectedLocation.label)}</div>
          <div style="font-family:monospace;font-size:11px;color:#67e8f9;margin-top:2px;">
            ${selectedLocation.latitude.toFixed(4)}, ${selectedLocation.longitude.toFixed(4)}
          </div>
          ${accuracyLine}
          ${safeSummary}
        </div>`,
      );
    }

    for (const sample of routeSamples) {
      const color = colorForRiskCategory(sample.risk_category);
      const marker = L.circleMarker([sample.latitude, sample.longitude], {
        radius: sample.index === 0 || sample.label === "Destination" ? 10 : 8,
        color: "#ecfeff",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      }).addTo(layer);

      const riskLine =
        sample.risk_score !== null
          ? `${sample.risk_score.toFixed(1)}/100 (${labelForRisk(sample.risk_category)})`
          : labelForRisk(sample.risk_category);
      const tempText =
        sample.weather?.temperature_c !== null && sample.weather?.temperature_c !== undefined
          ? `${sample.weather.temperature_c.toFixed(1)} °C`
          : "Unavailable";
      const visText = formatVisibility(sample.weather?.visibility_m);
      const aqText =
        sample.air_quality?.european_aqi !== null && sample.air_quality?.european_aqi !== undefined
          ? `${Math.round(sample.air_quality.european_aqi)} EAQI`
          : "Unavailable";
      const missingText =
        sample.missing_data.length > 0
          ? `<div style="margin-top:4px;font-size:11px;color:#fcd34d;">Missing: ${escapeHtml(sample.missing_data.join(", "))}</div>`
          : "";

      marker.bindPopup(
        `<div style="min-width:205px;">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:${color};font-weight:700;">
            ${escapeHtml(sample.label)} • ${sample.distance_from_origin_km.toFixed(1)} km
          </div>
          <div style="font-size:12px;color:#ffffff;font-weight:600;margin-top:2px;">
            Risk: ${escapeHtml(riskLine)}
          </div>
          <div style="font-size:11px;color:#cbd5e1;margin-top:4px;">
            Visibility: ${escapeHtml(visText)} • Temp: ${escapeHtml(tempText)}<br/>
            Air Quality: ${escapeHtml(aqText)}<br/>
            Confidence: ${sample.confidence_score.toFixed(0)}/100 (${escapeHtml(sample.confidence_classification)})<br/>
            ETA: ${escapeHtml(formatDateTime(sample.estimated_arrival_time))}
          </div>
          ${missingText}
        </div>`,
      );
    }

    for (const report of reports) {
      const color = colorForHazardType(report.hazard_type);
      const faded = report.is_expired || report.is_duplicate;
      const marker = L.marker([report.latitude, report.longitude], {
        icon: buildCategoryMarkerIcon(report.hazard_type, faded),
      }).addTo(layer);

      const statusLabel = labelForReportStatus(report.status);
      const corrobText =
        report.corroboration_count > 1
          ? ` • ${report.corroboration_count} independent reports`
          : "";
      marker.bindPopup(
        `<div style="min-width:210px;">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:${color};font-weight:700;">
            ${escapeHtml(labelForHazardType(report.hazard_type))} • ${escapeHtml(report.severity)}
          </div>
          <div style="font-weight:600;color:#ffffff;font-size:13px;margin-top:2px;">${escapeHtml(report.location_label)}</div>
          <div style="font-size:12px;color:#e2e8f0;margin-top:4px;">${escapeHtml(report.description)}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:6px;">
            Reported: ${escapeHtml(formatDateTime(report.reported_at))} (${Math.round(report.age_minutes)} min ago)
          </div>
          <div style="font-size:11px;color:#67e8f9;margin-top:3px;font-weight:600;">
            Status: ${escapeHtml(statusLabel)}${escapeHtml(corrobText)}
          </div>
          <div style="font-size:10px;color:#cbd5e1;margin-top:4px;border-top:1px solid #223457;padding-top:4px;">
            ${escapeHtml(report.reliability_notice)}
          </div>
        </div>`,
      );
    }
  }, [selectedLocation, selectedSummary, reports, routeGeometry, routeSamples]);

  return (
    <div
      ref={containerRef}
      data-testid="leaflet-map"
      className={`${heightClass} w-full overflow-hidden rounded-xl border border-navy-700`}
    />
  );
}
