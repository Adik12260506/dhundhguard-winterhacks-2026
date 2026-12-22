import { useState, type FormEvent } from "react";
import { Crosshair, Loader2, MapPin, Search, X } from "lucide-react";

import { searchLocations } from "../services/dhundhguardService";
import type { LocationSearchResult, SelectedLocation } from "../types/api";

interface LocationSelectorProps {
  selectedLocation: SelectedLocation | null;
  onSelect: (location: SelectedLocation) => void;
  onClear?: () => void;
  title?: string;
  compact?: boolean;
}

export function LocationSelector({
  selectedLocation,
  onSelect,
  onClear,
  title = "Location Selection",
  compact = false,
}: LocationSelectorProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LocationSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [showCoords, setShowCoords] = useState(false);
  const [latInput, setLatInput] = useState(
    selectedLocation ? String(selectedLocation.latitude) : "",
  );
  const [lonInput, setLonInput] = useState(
    selectedLocation ? String(selectedLocation.longitude) : "",
  );
  const [coordError, setCoordError] = useState<string | null>(null);

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchError("Enter at least 2 characters to search for a place.");
      return;
    }

    setSearching(true);
    setSearchError(null);
    setHasSearched(true);
    try {
      const response = await searchLocations(trimmed, 6);
      setResults(response.data.results);
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : "Location search failed.");
    } finally {
      setSearching(false);
    }
  }

  function handleSelectResult(item: LocationSearchResult) {
    onSelect({
      latitude: item.latitude,
      longitude: item.longitude,
      label: item.display_name,
      source: "search",
    });
    setResults([]);
    setHasSearched(false);
    setQuery("");
    setSearchError(null);
    setLatInput(item.latitude.toFixed(4));
    setLonInput(item.longitude.toFixed(4));
  }

  function handleGeolocation() {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError("Browser geolocation is not supported on this device.");
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoLoading(false);
        const lat = Number(position.coords.latitude.toFixed(5));
        const lon = Number(position.coords.longitude.toFixed(5));
        setLatInput(lat.toFixed(4));
        setLonInput(lon.toFixed(4));
        onSelect({
          latitude: lat,
          longitude: lon,
          label: `Current Location (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
          source: "geolocation",
          accuracyMeters: Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : undefined,
          timestamp: new Date(position.timestamp).toISOString(),
        });
      },
      (err) => {
        setGeoLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError("Location permission denied. Search for a city or enter coordinates.");
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError("Position unavailable from browser geolocation.");
        } else {
          setGeoError("Location request timed out. Please try again or search manually.");
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  function handleManualCoords(event: FormEvent) {
    event.preventDefault();
    setCoordError(null);
    const lat = Number(latInput);
    const lon = Number(lonInput);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setCoordError("Latitude must be a number between -90 and 90.");
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setCoordError("Longitude must be a number between -180 and 180.");
      return;
    }

    onSelect({
      latitude: Number(lat.toFixed(5)),
      longitude: Number(lon.toFixed(5)),
      label: `Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      source: "coordinates",
    });
    setShowCoords(false);
  }

  return (
    <section
      aria-label={title}
      className={`rounded-xl border border-navy-700 bg-navy-900 ${compact ? "p-4" : "p-5"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">{title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleGeolocation}
            disabled={geoLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-850 px-3 py-1.5 text-xs font-medium text-cyan-300 transition hover:border-cyan-500/40 hover:bg-navy-800 disabled:opacity-60"
          >
            {geoLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            Use My Location
          </button>
          <button
            type="button"
            onClick={() => setShowCoords((prev) => !prev)}
            className="rounded-lg border border-navy-700 bg-navy-850 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            {showCoords ? "Hide Coordinates" : "Enter Coordinates"}
          </button>
          {selectedLocation && onClear && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear selected location"
              className="inline-flex items-center gap-1 rounded-lg border border-navy-700 bg-navy-850 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      <form onSubmit={(e) => void handleSearch(e)} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search city, highway, or landmark (e.g., Chandigarh, Manali, New Delhi)"
            aria-label="Search for a location"
            className="w-full rounded-lg border border-navy-700 bg-navy-950 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-navy-950 transition hover:bg-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-300 disabled:opacity-60"
        >
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Search
        </button>
      </form>

      {searchError && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {searchError}
        </p>
      )}
      {geoError && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {geoError}
        </p>
      )}

      {results.length > 0 && (
        <ul
          aria-label="Location search results"
          className="mt-3 divide-y divide-navy-800 rounded-lg border border-navy-700 bg-navy-950"
        >
          {results.map((item) => (
            <li key={`${item.latitude}-${item.longitude}-${item.display_name}`}>
              <button
                type="button"
                onClick={() => handleSelectResult(item)}
                className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-navy-850"
              >
                <span className="text-sm text-slate-200">{item.display_name}</span>
                <span className="shrink-0 font-mono text-[11px] text-cyan-300">
                  {item.latitude.toFixed(3)}, {item.longitude.toFixed(3)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {hasSearched && !searching && !searchError && results.length === 0 && (
        <p className="mt-2 text-xs text-slate-400">
          No places matched that search query. Try another place name or enter coordinates manually.
        </p>
      )}

      {showCoords && (
        <form
          onSubmit={handleManualCoords}
          className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-navy-700 bg-navy-950 p-3 sm:grid-cols-3"
        >
          <input
            type="number"
            step="any"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            placeholder="Latitude (-90 to 90)"
            aria-label="Latitude"
            className="rounded-lg border border-navy-700 bg-navy-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <input
            type="number"
            step="any"
            value={lonInput}
            onChange={(e) => setLonInput(e.target.value)}
            placeholder="Longitude (-180 to 180)"
            aria-label="Longitude"
            className="rounded-lg border border-navy-700 bg-navy-900 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            Apply Coordinates
          </button>
          {coordError && (
            <p role="alert" className="text-xs text-rose-300 sm:col-span-3">
              {coordError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
