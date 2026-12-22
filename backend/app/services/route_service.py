"""Route-based winter travel assessment and smart departure comparison service."""

import asyncio
from datetime import UTC, datetime, timedelta

from app.core.exceptions import AppError
from app.core.geo import SampleCoordinate, sample_route_coordinates
from app.schemas.community import RouteSummary
from app.schemas.risk import ConfidenceClassification, HazardReportSummary, RiskCategory
from app.schemas.route import (
    RouteAssessmentResponse,
    RouteDepartureWindow,
    RouteDepartureWindowsResponse,
    RouteRiskSummary,
    RouteSamplePoint,
    SamplingPolicy,
)
from app.schemas.weather import (
    AirQualityReadings,
    Coordinates,
    DataAvailability,
    HourlyAirQualityPoint,
    HourlyWeatherPoint,
    WeatherIntelligenceResponse,
    WeatherObservations,
)
from app.services.confidence_engine import evaluate_confidence
from app.services.geocoding_service import GeocodingService
from app.services.reports_store import ReportsStore
from app.services.risk_engine import DEFAULT_RISK_CONFIG, evaluate_risk
from app.services.weather_service import WeatherService

_MAX_FORECAST_MATCH_MINUTES = 90.0
_MIN_COVERAGE_FOR_RECOMMENDATION = 0.75
_MIN_CONFIDENCE_FOR_RECOMMENDATION = 55.0
_MAX_CONCURRENT_WEATHER_CALLS = 3


def _to_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(UTC)
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def _round_up_hour(dt: datetime) -> datetime:
    base = dt.replace(minute=0, second=0, microsecond=0)
    if dt > base:
        return base + timedelta(hours=1)
    return base


def _classify_confidence(score: float) -> ConfidenceClassification:
    if score >= 80.0:
        return "high"
    if score >= 60.0:
        return "moderate"
    if score >= 35.0:
        return "low"
    return "insufficient"


def _category_from_score(score: float) -> RiskCategory:
    t = DEFAULT_RISK_CONFIG.thresholds
    if score >= t.category_severe_min:
        return "severe"
    if score >= t.category_high_min:
        return "high"
    if score >= t.category_elevated_min:
        return "elevated"
    if score >= t.category_moderate_min:
        return "moderate"
    return "low"


def _match_closest_weather(
    hourly: list[HourlyWeatherPoint],
    target_time: datetime,
) -> HourlyWeatherPoint | None:
    if not hourly:
        return None
    best = min(hourly, key=lambda pt: abs((pt.time - target_time).total_seconds()))
    diff_min = abs((best.time - target_time).total_seconds()) / 60.0
    return best if diff_min <= _MAX_FORECAST_MATCH_MINUTES else None


def _match_closest_aq(
    hourly: list[HourlyAirQualityPoint],
    target_time: datetime,
) -> HourlyAirQualityPoint | None:
    if not hourly:
        return None
    best = min(hourly, key=lambda pt: abs((pt.time - target_time).total_seconds()))
    diff_min = abs((best.time - target_time).total_seconds()) / 60.0
    return best if diff_min <= _MAX_FORECAST_MATCH_MINUTES else None


def _evaluate_sample_at_time(
    sample: SampleCoordinate,
    intel: WeatherIntelligenceResponse | None,
    *,
    error_message: str | None,
    departure_time: datetime,
    total_distance_km: float,
    total_duration_minutes: float,
    hazards: HazardReportSummary | None,
    reference_now: datetime,
) -> RouteSamplePoint:
    fraction = (
        sample.distance_from_origin_km / total_distance_km if total_distance_km > 0 else 0.0
    )
    eta = departure_time + timedelta(minutes=total_duration_minutes * min(1.0, max(0.0, fraction)))

    if intel is None:
        return RouteSamplePoint(
            index=sample.index,
            label=sample.label,
            latitude=sample.latitude,
            longitude=sample.longitude,
            distance_from_origin_km=sample.distance_from_origin_km,
            estimated_arrival_time=eta,
            data_status="unavailable",
            risk_score=None,
            risk_category="insufficient_data",
            confidence_score=0.0,
            confidence_classification="insufficient",
            missing_data=["weather_forecast", "visibility", "air_quality"],
            error_message=error_message or "Weather forecast unavailable for this coordinate.",
        )

    matched_wx = _match_closest_weather(intel.hourly_forecast, eta)
    matched_aq = _match_closest_aq(intel.hourly_air_quality, eta)

    wx_obs: WeatherObservations | None = None
    if matched_wx is not None:
        wx_obs = WeatherObservations(
            observation_time=matched_wx.time,
            temperature_c=matched_wx.temperature_c,
            relative_humidity_pct=matched_wx.relative_humidity_pct,
            visibility_m=matched_wx.visibility_m,
            wind_speed_kmh=matched_wx.wind_speed_kmh,
            precipitation_mm=matched_wx.precipitation_mm,
        )

    aq_obs: AirQualityReadings | None = None
    if matched_aq is not None:
        aq_obs = AirQualityReadings(
            observation_time=matched_aq.time,
            pm2_5=matched_aq.pm2_5,
            pm10=matched_aq.pm10,
            european_aqi=matched_aq.european_aqi,
            us_aqi=matched_aq.us_aqi,
        )

    # Track upstream observation freshness accurately.
    obs_time = intel.observation_timestamp
    age_min: float | None = None
    if obs_time is not None:
        aware_obs = obs_time if obs_time.tzinfo is not None else obs_time.replace(tzinfo=UTC)
        age_min = round(max(0.0, (reference_now - aware_obs).total_seconds() / 60.0), 1)

    flags = {
        "temperature": wx_obs is not None and wx_obs.temperature_c is not None,
        "relative_humidity": wx_obs is not None and wx_obs.relative_humidity_pct is not None,
        "visibility": wx_obs is not None and wx_obs.visibility_m is not None,
        "wind_speed": wx_obs is not None and wx_obs.wind_speed_kmh is not None,
        "precipitation": wx_obs is not None and wx_obs.precipitation_mm is not None,
        "hourly_weather_forecast": matched_wx is not None,
        "pm2_5": aq_obs is not None and aq_obs.pm2_5 is not None,
        "pm10": aq_obs is not None and aq_obs.pm10 is not None,
        "european_aqi": aq_obs is not None and aq_obs.european_aqi is not None,
        "us_aqi": aq_obs is not None and aq_obs.us_aqi is not None,
        "hourly_air_quality_forecast": matched_aq is not None,
    }
    missing = [name for name, ok in flags.items() if not ok]
    availability = DataAvailability(**flags, missing_measurements=missing)

    risk = evaluate_risk(weather=wx_obs, air_quality=aq_obs, hazards=hazards)
    confidence = evaluate_confidence(
        availability=availability,
        sources=intel.sources,
        hazards=hazards,
        now=reference_now,
    )

    vis_sev = next(
        (f.severity for f in risk.factors if f.hazard_domain == "visibility"),
        None,
    )
    aq_sev = next(
        (f.severity for f in risk.factors if f.hazard_domain == "air_quality"),
        None,
    )
    cached = any(src.cached for src in intel.sources.values())

    if matched_wx is None:
        status = "unavailable" if matched_aq is None else "partial"
    elif missing:
        status = "partial"
    else:
        status = "ok"

    return RouteSamplePoint(
        index=sample.index,
        label=sample.label,
        latitude=sample.latitude,
        longitude=sample.longitude,
        distance_from_origin_km=sample.distance_from_origin_km,
        estimated_arrival_time=eta,
        forecast_time=matched_wx.time if matched_wx is not None else (
            matched_aq.time if matched_aq is not None else None
        ),
        observation_age_minutes=age_min,
        data_status=status,
        cached=cached,
        weather=wx_obs,
        air_quality=aq_obs,
        risk_score=risk.score,
        risk_category=risk.category,
        visibility_severity=vis_sev,
        air_quality_severity=aq_sev,
        confidence_score=confidence.score,
        confidence_classification=confidence.classification,
        missing_data=confidence.missing_data,
        error_message=None if matched_wx is not None else "No hourly weather forecast matched ETA.",
    )


def _summarize_samples(samples: list[RouteSamplePoint]) -> RouteRiskSummary:
    total = len(samples)
    if total == 0:
        return RouteRiskSummary(
            overall_risk_score=None,
            overall_risk_category="insufficient_data",
            is_complete=False,
            forecast_coverage=0.0,
            visibility_coverage=0.0,
            average_confidence_score=0.0,
            confidence_classification="insufficient",
            missing_data=["route_samples"],
            warnings=["No route sample points could be generated."],
        )

    with_wx = [s for s in samples if s.weather is not None]
    with_vis = [s for s in samples if s.weather is not None and s.weather.visibility_m is not None]
    scored = [s for s in samples if s.risk_score is not None]

    forecast_cov = round(len(with_wx) / total, 3)
    vis_cov = round(len(with_vis) / total, 3)
    avg_conf = round(sum(s.confidence_score for s in samples) / total, 1)
    conf_cls = _classify_confidence(avg_conf)

    missing_union: list[str] = []
    for s in samples:
        for item in s.missing_data:
            if item not in missing_union:
                missing_union.append(item)

    highest = (
        max(scored, key=lambda s: s.risk_score or 0.0)
        if scored
        else None
    )

    indicators: list[str] = []
    warnings: list[str] = []

    vis_values = [
        s.weather.visibility_m
        for s in with_vis
        if s.weather and s.weather.visibility_m is not None
    ]
    if vis_values:
        min_vis = min(vis_values)
        if min_vis <= 200.0:
            indicators.append(f"Dense fog pocket detected (minimum visibility {min_vis:.0f} m).")
        elif min_vis <= 1000.0:
            indicators.append(f"Low visibility forecast (minimum {min_vis:.0f} m).")
        else:
            indicators.append(f"Lowest sampled visibility is {min_vis / 1000:.1f} km.")

    temps = [
        s.weather.temperature_c
        for s in with_wx
        if s.weather and s.weather.temperature_c is not None
    ]
    if temps and min(temps) <= 0.0:
        indicators.append(f"Freezing temperatures along route (min {min(temps):.1f} °C).")
    elif temps and min(temps) <= 3.0:
        indicators.append(f"Near-freezing temperatures along route (min {min(temps):.1f} °C).")

    precips = [
        s.weather.precipitation_mm
        for s in with_wx
        if s.weather and s.weather.precipitation_mm is not None
    ]
    if precips and max(precips) >= 0.2:
        indicators.append(f"Precipitation forecast up to {max(precips):.2f} mm.")

    aqis = [
        s.air_quality.european_aqi
        for s in samples
        if s.air_quality and s.air_quality.european_aqi is not None
    ]
    if aqis and max(aqis) >= 60.0:
        indicators.append(
            f"Poor air quality (max EAQI {max(aqis):.0f}) flagged as a separate respiratory "
            "hazard from visibility."
        )

    is_complete = forecast_cov == 1.0 and vis_cov == 1.0

    if forecast_cov < 1.0:
        warnings.append(
            f"Weather forecast data is missing for {total - len(with_wx)} of {total} sampled "
            "route point(s)."
        )
    if vis_cov < 1.0:
        warnings.append(
            f"Visibility data is missing for {total - len(with_vis)} of {total} sampled point(s). "
            "Missing visibility is never treated as clear."
        )

    if not scored or forecast_cov < 0.5 or vis_cov < 0.5:
        warnings.append(
            "Data coverage is insufficient; this route must NOT be labeled safe."
        )
        overall_score = (
            round(
                0.6 * (highest.risk_score or 0.0)
                + 0.4 * (sum(s.risk_score or 0.0 for s in scored) / len(scored)),
                1,
            )
            if scored and highest is not None
            else None
        )
        return RouteRiskSummary(
            overall_risk_score=overall_score,
            overall_risk_category="insufficient_data",
            is_complete=False,
            forecast_coverage=forecast_cov,
            visibility_coverage=vis_cov,
            highest_risk_sample=highest,
            average_confidence_score=avg_conf,
            confidence_classification=conf_cls if vis_cov >= 0.5 else (
                "low" if conf_cls in ("high", "moderate") else conf_cls
            ),
            missing_data=missing_union,
            environmental_indicators=indicators,
            warnings=warnings,
        )

    assert highest is not None
    avg_score = sum(s.risk_score or 0.0 for s in scored) / len(scored)
    # Emphasize the worst segment so localized fog pockets are not averaged away.
    overall_score = round(0.6 * (highest.risk_score or 0.0) + 0.4 * avg_score, 1)
    overall_category = _category_from_score(overall_score)

    if not is_complete and overall_category == "low":
        warnings.append(
            "Estimated risk appears low only among available samples; incomplete data prevents "
            "labeling the full route safe."
        )

    return RouteRiskSummary(
        overall_risk_score=overall_score,
        overall_risk_category=overall_category,
        is_complete=is_complete,
        forecast_coverage=forecast_cov,
        visibility_coverage=vis_cov,
        highest_risk_sample=highest,
        average_confidence_score=avg_conf,
        confidence_classification=conf_cls,
        missing_data=missing_union,
        environmental_indicators=indicators,
        warnings=warnings,
    )


def _describe_risk_changes(
    window: RouteDepartureWindow,
    baseline: RouteDepartureWindow,
) -> list[str]:
    changes: list[str] = []

    if window.risk_score is not None and baseline.risk_score is not None:
        delta = window.risk_score - baseline.risk_score
        if delta <= -8.0:
            changes.append(f"Overall route risk drops by {abs(delta):.1f} pts vs. earliest window.")
        elif delta >= 8.0:
            changes.append(f"Overall route risk rises by {delta:.1f} pts vs. earliest window.")

    if window.min_visibility_m is not None and baseline.min_visibility_m is not None:
        vis_diff = window.min_visibility_m - baseline.min_visibility_m
        if vis_diff >= 1000.0:
            changes.append(
                f"Minimum visibility improves to {window.min_visibility_m / 1000:.1f} km."
            )
        elif vis_diff <= -1000.0:
            changes.append(
                f"Minimum visibility deteriorates to {window.min_visibility_m / 1000:.1f} km."
            )
        elif window.min_visibility_m <= 500.0:
            changes.append(
                f"Low visibility persists ({window.min_visibility_m:.0f} m)."
            )

    if window.max_european_aqi is not None and baseline.max_european_aqi is not None:
        aqi_diff = window.max_european_aqi - baseline.max_european_aqi
        if aqi_diff <= -15.0:
            changes.append(f"Peak European AQI improves to {window.max_european_aqi:.0f}.")
        elif aqi_diff >= 15.0:
            changes.append(
                f"Peak European AQI worsens to {window.max_european_aqi:.0f} "
                "(separate respiratory hazard)."
            )

    if window.forecast_coverage < 0.75:
        changes.append(
            f"Incomplete forecast coverage ({window.forecast_coverage * 100:.0f}% of samples)."
        )

    return changes


class RouteAssessmentService:
    """Orchestrates OSRM route generation, bounded weather sampling, and departure ranking."""

    def __init__(
        self,
        *,
        geocoding_service: GeocodingService,
        weather_service: WeatherService,
        reports_store: ReportsStore,
        reports_radius_km: float = 25.0,
        reports_max_age_hours: float = 12.0,
    ) -> None:
        self._geocoding_service = geocoding_service
        self._weather_service = weather_service
        self._reports_store = reports_store
        self._reports_radius_km = reports_radius_km
        self._reports_max_age_hours = reports_max_age_hours

    async def _fetch_sample_weather(
        self,
        samples: list[SampleCoordinate],
        *,
        forecast_hours: int,
    ) -> list[tuple[SampleCoordinate, WeatherIntelligenceResponse | None, str | None]]:
        semaphore = asyncio.Semaphore(_MAX_CONCURRENT_WEATHER_CALLS)

        async def _load_one(
            sample: SampleCoordinate,
        ) -> tuple[SampleCoordinate, WeatherIntelligenceResponse | None, str | None]:
            async with semaphore:
                try:
                    intel = await self._weather_service.get_weather_intelligence(
                        latitude=sample.latitude,
                        longitude=sample.longitude,
                        forecast_hours=forecast_hours,
                    )
                    return sample, intel, None
                except AppError as exc:
                    return sample, None, exc.message

        return await asyncio.gather(*(_load_one(s) for s in samples))

    def _summarize_route_reports(
        self,
        samples: list[SampleCoordinate],
    ) -> dict[int, HazardReportSummary | None]:
        summaries: dict[int, HazardReportSummary | None] = {}
        for sample in samples:
            summaries[sample.index] = self._reports_store.summarize_nearby(
                latitude=sample.latitude,
                longitude=sample.longitude,
                radius_km=self._reports_radius_km,
                max_age_hours=self._reports_max_age_hours,
            )
        return summaries

    async def _prepare_route(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        dest_lat: float,
        dest_lon: float,
        max_samples: int,
        min_spacing_km: float,
    ) -> tuple[RouteSummary, list[SampleCoordinate], SamplingPolicy]:
        route = await self._geocoding_service.fetch_route_or_raise(
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            dest_lat=dest_lat,
            dest_lon=dest_lon,
        )
        samples = sample_route_coordinates(
            route.geometry,
            max_samples=max_samples,
            min_spacing_km=min_spacing_km,
        )
        policy = SamplingPolicy(
            max_samples=max_samples,
            min_spacing_km=min_spacing_km,
            actual_samples=len(samples),
        )
        return route, samples, policy

    async def assess_route(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        dest_lat: float,
        dest_lon: float,
        departure_time: datetime | None = None,
        max_samples: int = 5,
        min_spacing_km: float = 15.0,
        forecast_hours: int = 48,
    ) -> RouteAssessmentResponse:
        """Assess modeled winter environmental risk along a sampled OSRM route."""
        depart_utc = _to_utc(departure_time)
        now_utc = datetime.now(UTC)

        route, samples, policy = await self._prepare_route(
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            dest_lat=dest_lat,
            dest_lon=dest_lon,
            max_samples=max_samples,
            min_spacing_km=min_spacing_km,
        )

        fetched = await self._fetch_sample_weather(samples, forecast_hours=forecast_hours)
        hazard_summaries = self._summarize_route_reports(samples)

        total_km = route.distance_km or 0.0
        total_min = route.duration_minutes or 0.0

        evaluated_points = [
            _evaluate_sample_at_time(
                sample,
                intel,
                error_message=err,
                departure_time=depart_utc,
                total_distance_km=total_km,
                total_duration_minutes=total_min,
                hazards=hazard_summaries.get(sample.index),
                reference_now=now_utc,
            )
            for sample, intel, err in fetched
        ]

        summary = _summarize_samples(evaluated_points)

        seen_reports = set()
        for sample in samples:
            nearby = self._reports_store.list_reports(
                latitude=sample.latitude,
                longitude=sample.longitude,
                radius_km=self._reports_radius_km,
                max_age_hours=self._reports_max_age_hours,
            )
            for rec in nearby:
                seen_reports.add(rec.id)

        return RouteAssessmentResponse(
            origin=Coordinates(latitude=origin_lat, longitude=origin_lon),
            destination=Coordinates(latitude=dest_lat, longitude=dest_lon),
            departure_time=depart_utc,
            route=route,
            sampling_policy=policy,
            samples=evaluated_points,
            summary=summary,
            nearby_reports_count=len(seen_reports),
            retrieved_at=now_utc,
        )

    async def compare_departure_windows(
        self,
        *,
        origin_lat: float,
        origin_lon: float,
        dest_lat: float,
        dest_lon: float,
        start_time: datetime | None = None,
        window_count: int = 8,
        interval_hours: int = 2,
        max_samples: int = 5,
        min_spacing_km: float = 15.0,
    ) -> RouteDepartureWindowsResponse:
        """Compare route-wide risk and confidence across upcoming departure windows."""
        now_utc = datetime.now(UTC)
        first_window = _round_up_hour(_to_utc(start_time))
        forecast_horizon = min(72, max(24, window_count * interval_hours + 6))

        route, samples, policy = await self._prepare_route(
            origin_lat=origin_lat,
            origin_lon=origin_lon,
            dest_lat=dest_lat,
            dest_lon=dest_lon,
            max_samples=max_samples,
            min_spacing_km=min_spacing_km,
        )

        # Fetch hourly forecasts once per sampled coordinate; reuse across all windows.
        fetched = await self._fetch_sample_weather(samples, forecast_hours=forecast_horizon)
        hazard_summaries = self._summarize_route_reports(samples)

        total_km = route.distance_km or 0.0
        total_min = route.duration_minutes or 0.0

        windows: list[RouteDepartureWindow] = []
        for idx in range(window_count):
            depart_time = first_window + timedelta(hours=idx * interval_hours)
            eta = depart_time + timedelta(minutes=total_min)

            evaluated = [
                _evaluate_sample_at_time(
                    sample,
                    intel,
                    error_message=err,
                    departure_time=depart_time,
                    total_distance_km=total_km,
                    total_duration_minutes=total_min,
                    hazards=hazard_summaries.get(sample.index),
                    reference_now=now_utc,
                )
                for sample, intel, err in fetched
            ]
            summary = _summarize_samples(evaluated)

            vis_list = [
                pt.weather.visibility_m
                for pt in evaluated
                if pt.weather is not None and pt.weather.visibility_m is not None
            ]
            aq_list = [
                pt.air_quality.european_aqi
                for pt in evaluated
                if pt.air_quality is not None and pt.air_quality.european_aqi is not None
            ]

            windows.append(
                RouteDepartureWindow(
                    departure_time=depart_time,
                    estimated_arrival_time=eta,
                    risk_score=summary.overall_risk_score,
                    risk_category=summary.overall_risk_category,
                    confidence_score=summary.average_confidence_score,
                    confidence_classification=summary.confidence_classification,
                    forecast_coverage=summary.forecast_coverage,
                    visibility_coverage=summary.visibility_coverage,
                    min_visibility_m=round(min(vis_list), 1) if vis_list else None,
                    max_european_aqi=round(max(aq_list), 1) if aq_list else None,
                    highest_risk_section_label=(
                        summary.highest_risk_sample.label
                        if summary.highest_risk_sample is not None
                        else None
                    ),
                    highest_risk_section_score=(
                        summary.highest_risk_sample.risk_score
                        if summary.highest_risk_sample is not None
                        else None
                    ),
                    missing_data=summary.missing_data,
                )
            )

        if windows:
            baseline = windows[0]
            enriched: list[RouteDepartureWindow] = []
            for idx, win in enumerate(windows):
                changes = (
                    ["Baseline comparison window."]
                    if idx == 0
                    else _describe_risk_changes(win, baseline)
                )
                enriched.append(win.model_copy(update={"major_risk_changes": changes}))
            windows = enriched

        eligible = [
            w
            for w in windows
            if w.risk_score is not None
            and w.forecast_coverage >= _MIN_COVERAGE_FOR_RECOMMENDATION
            and w.visibility_coverage >= _MIN_COVERAGE_FOR_RECOMMENDATION
            and w.confidence_score >= _MIN_CONFIDENCE_FOR_RECOMMENDATION
        ]

        recommended: RouteDepartureWindow | None = None
        if eligible:
            best = min(
                eligible,
                key=lambda w: (w.risk_score or 100.0, -w.confidence_score, w.departure_time),
            )
            updated: list[RouteDepartureWindow] = []
            for win in windows:
                if win.departure_time == best.departure_time:
                    rec = win.model_copy(update={"is_recommended": True})
                    updated.append(rec)
                    recommended = rec
                else:
                    updated.append(win)
            windows = updated
            explanation = (
                f"Potentially lower-risk window: {recommended.departure_time.isoformat()} "
                f"(estimated risk {recommended.risk_score:.1f}/100, {recommended.risk_category}, "
                f"confidence {recommended.confidence_score:.0f}/100 with "
                f"{recommended.forecast_coverage * 100:.0f}% forecast coverage). "
                "Verify live road conditions before departure."
            )
            supported = True
        else:
            supported = False
            explanation = (
                "No reliable departure recommendation can be made because forecast coverage, "
                "visibility data, or data confidence is inadequate across upcoming windows."
            )

        return RouteDepartureWindowsResponse(
            origin=Coordinates(latitude=origin_lat, longitude=origin_lon),
            destination=Coordinates(latitude=dest_lat, longitude=dest_lon),
            route=route,
            sampling_policy=policy,
            windows=windows,
            recommended_window=recommended,
            recommendation_supported=supported,
            recommendation_explanation=explanation,
            retrieved_at=now_utc,
        )
