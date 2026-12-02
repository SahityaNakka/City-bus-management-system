from datetime import date, datetime, timedelta, timezone
import math
from typing import Iterable
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    IST_TZ = ZoneInfo("Asia/Kolkata")
except ZoneInfoNotFoundError:
    IST_TZ = timezone(timedelta(hours=5, minutes=30))

ROAD_FACTOR = 1.25
AVG_URBAN_BUS_SPEED_KMH = 24.0
STOP_BUFFER_MINUTES = 2

# Built-in demo coordinates for major Hyderabad localities & transit hubs
HYDERABAD_LOCATIONS: dict[str, tuple[float, float]] = {
    "secunderabad": (17.4344, 78.5013),
    "secunderabad junction": (17.4344, 78.5013),
    "secunderabad station": (17.4344, 78.5013),
    "paradise": (17.4417, 78.4877),
    "paradise circle": (17.4417, 78.4877),
    "begumpet": (17.4447, 78.4664),
    "begumpet metro": (17.4447, 78.4664),
    "ameerpet": (17.4375, 78.4483),
    "ameerpet metro hub": (17.4375, 78.4483),
    "jubilee hills": (17.4285, 78.4126),
    "jubilee hills checkpost": (17.4285, 78.4126),
    "madhapur": (17.4483, 78.3915),
    "hitec city": (17.4504, 78.3808),
    "hitec city cyber towers": (17.4504, 78.3808),
    "cyber towers": (17.4504, 78.3808),
    "gachibowli": (17.4401, 78.3489),
    "gachibowli circle": (17.4401, 78.3489),
    "miyapur": (17.4968, 78.3614),
    "miyapur x roads": (17.4968, 78.3614),
    "kukatpally": (17.4849, 78.4138),
    "kphb": (17.4933, 78.4024),
    "kukatpally (kphb)": (17.4933, 78.4024),
    "lb nagar": (17.3457, 78.5522),
    "lb nagar ring road": (17.3457, 78.5522),
    "dilsukhnagar": (17.3688, 78.5247),
    "dilsukhnagar bus depot": (17.3688, 78.5247),
    "koti": (17.3850, 78.4867),
    "koti bus terminal": (17.3850, 78.4867),
    "mehdipatnam": (17.3958, 78.4312),
    "mehdipatnam rythu bazar": (17.3958, 78.4312),
    "uppal": (17.4058, 78.5591),
    "uppal x roads": (17.4058, 78.5591),
    "jbs": (17.4452, 78.4979),
    "jubilee bus station": (17.4452, 78.4979),
    "habsiguda": (17.4177, 78.5396),
    "tarnaka": (17.4278, 78.5326),
    "nacharam": (17.4326, 78.5554),
    "charminar": (17.3616, 78.4747),
    "charminar bus stand": (17.3616, 78.4747),
    "shamshabad": (17.2403, 78.4294),
    "rgia airport": (17.2403, 78.4294),
    "rgia airport (shamshabad)": (17.2403, 78.4294),
    "patancheru": (17.5287, 78.2667),
    "patancheru terminal": (17.5287, 78.2667),
    "banjara hills": (17.4156, 78.4347),
    "panjagutta": (17.4264, 78.4521),
    "tarnaka": (17.4278, 78.5326),
    "kondapur": (17.4622, 78.3568),
    "abids": (17.3910, 78.4754),
    "nampally": (17.3917, 78.4671),
    "lakdikapul": (17.4048, 78.4606),
}


def local_today() -> date:
    """Return current local business date in IST (Asia/Kolkata) to avoid UTC midnight drift."""
    return datetime.now(IST_TZ).date()


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * earth_radius_km * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_road_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    if abs(lat1 - lat2) < 1e-6 and abs(lon1 - lon2) < 1e-6:
        return 0.0
    raw = haversine_km(lat1, lon1, lat2, lon2)
    return round(max(0.5, raw * ROAD_FACTOR), 1)


def estimate_duration_minutes(distance_km: float, intermediate_stops: int = 0) -> int:
    if distance_km <= 0:
        return 0
    travel_min = (distance_km / AVG_URBAN_BUS_SPEED_KMH) * 60.0
    buffer_min = max(0, intermediate_stops) * STOP_BUFFER_MINUTES
    return max(1, int(round(travel_min + buffer_min)))


def lookup_place_coords(
    name: str | None,
    stop_coords: Iterable[tuple[str, float | None, float | None]] = (),
) -> tuple[float, float] | None:
    if not name or not name.strip():
        return None
    normalized = " ".join(name.strip().lower().split())

    for stop_name, lat, lng in stop_coords:
        if lat is None or lng is None:
            continue
        norm_stop = " ".join(stop_name.strip().lower().split())
        if norm_stop == normalized or normalized in norm_stop or norm_stop in normalized:
            return (float(lat), float(lng))

    if normalized in HYDERABAD_LOCATIONS:
        return HYDERABAD_LOCATIONS[normalized]

    # Longest-key substring match so specific names match before short ones
    for key, coords in sorted(HYDERABAD_LOCATIONS.items(), key=lambda kv: len(kv[0]), reverse=True):
        if key in normalized or normalized in key:
            return coords
    return None


def compute_stop_timeline_metrics(
    coords_list: list[tuple[float, float] | None],
) -> tuple[list[tuple[float, int]], float, int]:
    """Compute cumulative (distance_km, minutes_from_start) for ordered stops plus route totals."""
    if not coords_list:
        return [], 0.0, 0

    cumulative_dist = 0.0
    results: list[tuple[float, int]] = []
    prev_coords: tuple[float, float] | None = None

    for idx, coords in enumerate(coords_list):
        if idx == 0:
            results.append((0.0, 0))
            prev_coords = coords
            continue

        if prev_coords is not None and coords is not None:
            seg_dist = estimate_road_distance_km(
                prev_coords[0], prev_coords[1], coords[0], coords[1]
            )
            cumulative_dist = round(cumulative_dist + seg_dist, 1)
            prev_coords = coords

        intermediate_count = max(0, idx - 1)
        cum_minutes = estimate_duration_minutes(cumulative_dist, intermediate_stops=intermediate_count)
        results.append((cumulative_dist, cum_minutes))

    total_dist = results[-1][0] if results else 0.0
    total_min = results[-1][1] if results else 0
    return results, total_dist, total_min
