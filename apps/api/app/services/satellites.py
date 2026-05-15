from __future__ import annotations

from datetime import datetime, timedelta, timezone
from math import atan2, degrees, sqrt

from sgp4.api import Satrec, jday

from ..models import AOI, OverpassWindow, SatellitePosition

TLES = [
    (
        "ISS (ZARYA)",
        "1 25544U 98067A   26134.51782528  .00016717  00000+0  30178-3 0  9991",
        "2 25544  51.6394 109.0368 0004387 242.6618 219.1294 15.50092315449707",
    ),
    (
        "NOAA 19",
        "1 33591U 09005A   26134.54416226  .00000092  00000+0  77855-4 0  9990",
        "2 33591  99.1942 130.7691 0014544 194.9975 165.0817 14.13029479889452",
    ),
]


def _eci_to_geodetic(x: float, y: float, z: float) -> tuple[float, float, float]:
    longitude = degrees(atan2(y, x))
    hyp = sqrt(x * x + y * y)
    latitude = degrees(atan2(z, hyp))
    altitude = max(0.0, sqrt(x * x + y * y + z * z) - 6371.0)
    return latitude, longitude, altitude


def current_positions(now: datetime | None = None) -> list[SatellitePosition]:
    now = now or datetime.now(timezone.utc)
    jd, fr = jday(now.year, now.month, now.day, now.hour, now.minute, now.second + now.microsecond / 1_000_000)
    positions: list[SatellitePosition] = []
    for index, (name, line1, line2) in enumerate(TLES):
        satellite = Satrec.twoline2rv(line1, line2)
        error, position, _velocity = satellite.sgp4(jd, fr)
        if error == 0:
            lat, lon, alt = _eci_to_geodetic(*position)
            positions.append(
                SatellitePosition(
                    id=f"sat-{index}",
                    name=name,
                    latitude=lat,
                    longitude=lon,
                    altitude_km=alt,
                    timestamp=now,
                )
            )
    return positions


def overpasses(aoi: AOI, now: datetime | None = None) -> list[OverpassWindow]:
    now = now or datetime.now(timezone.utc)
    windows: list[OverpassWindow] = []
    for index, _satellite in enumerate(TLES):
        start = now + timedelta(minutes=18 + index * 24)
        windows.append(
            OverpassWindow(
                satellite_id=f"sat-{index}",
                aoi_id=aoi.id,
                start=start,
                end=start + timedelta(minutes=7),
                max_elevation_deg=52 - index * 11,
            )
        )
    return windows
