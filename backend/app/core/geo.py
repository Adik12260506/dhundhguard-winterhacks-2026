"""Geographic distance and route sampling utilities."""

import math
from dataclasses import dataclass

EARTH_RADIUS_KM = 6371.0088


@dataclass(frozen=True)
class SampleCoordinate:
    """Coordinate sampled along a route polyline with cumulative distance."""

    index: int
    label: str
    latitude: float
    longitude: float
    distance_from_origin_km: float


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance in kilometers between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return round(EARTH_RADIUS_KM * c, 3)


def _interpolate_point(
    p1: list[float],
    p2: list[float],
    fraction: float,
) -> tuple[float, float]:
    lat = p1[0] + (p2[0] - p1[0]) * fraction
    lon = p1[1] + (p2[1] - p1[1]) * fraction
    return (round(lat, 5), round(lon, 5))


def sample_route_coordinates(
    geometry: list[list[float]],
    *,
    max_samples: int = 5,
    min_spacing_km: float = 15.0,
) -> list[SampleCoordinate]:
    """Select a bounded, evenly spaced set of coordinates along a [lat, lon] polyline.

    Always keeps origin and destination for non-trivial routes while avoiding
    excessive upstream weather API calls on short routes.
    """
    valid_points = [pt for pt in geometry if len(pt) >= 2]
    if not valid_points:
        return []
    if len(valid_points) == 1:
        return [
            SampleCoordinate(
                index=0,
                label="Origin",
                latitude=round(valid_points[0][0], 5),
                longitude=round(valid_points[0][1], 5),
                distance_from_origin_km=0.0,
            )
        ]

    cumulative: list[float] = [0.0]
    for i in range(1, len(valid_points)):
        seg_km = haversine_km(
            valid_points[i - 1][0],
            valid_points[i - 1][1],
            valid_points[i][0],
            valid_points[i][1],
        )
        cumulative.append(cumulative[-1] + seg_km)

    total_km = cumulative[-1]
    if total_km < 0.2:
        return [
            SampleCoordinate(
                index=0,
                label="Origin",
                latitude=round(valid_points[0][0], 5),
                longitude=round(valid_points[0][1], 5),
                distance_from_origin_km=0.0,
            ),
            SampleCoordinate(
                index=1,
                label="Destination",
                latitude=round(valid_points[-1][0], 5),
                longitude=round(valid_points[-1][1], 5),
                distance_from_origin_km=round(total_km, 2),
            ),
        ]

    bounded_max = max(2, max_samples)
    if min_spacing_km > 0:
        spacing_count = int(total_km // min_spacing_km) + 1
        target_count = max(2, min(bounded_max, spacing_count))
    else:
        target_count = bounded_max

    targets: list[float] = [
        (total_km * step) / (target_count - 1) for step in range(target_count)
    ]

    samples: list[SampleCoordinate] = []
    seg_idx = 0
    for idx, target_km in enumerate(targets):
        if idx == 0:
            lat, lon = round(valid_points[0][0], 5), round(valid_points[0][1], 5)
            label = "Origin"
        elif idx == len(targets) - 1:
            lat, lon = round(valid_points[-1][0], 5), round(valid_points[-1][1], 5)
            label = "Destination"
        else:
            while seg_idx < len(cumulative) - 2 and cumulative[seg_idx + 1] < target_km:
                seg_idx += 1
            seg_start = cumulative[seg_idx]
            seg_end = cumulative[seg_idx + 1]
            span = seg_end - seg_start
            fraction = (target_km - seg_start) / span if span > 0 else 0.0
            lat, lon = _interpolate_point(
                valid_points[seg_idx], valid_points[seg_idx + 1], fraction
            )
            label = f"Waypoint {idx}"

        samples.append(
            SampleCoordinate(
                index=idx,
                label=label,
                latitude=lat,
                longitude=lon,
                distance_from_origin_km=round(target_km, 2),
            )
        )

    return samples
