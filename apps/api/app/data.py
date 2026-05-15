from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .models import AOI, GeoFeature

AOIS = {
    "archipelago-sea": AOI(
        id="archipelago-sea",
        name="Archipelago Sea",
        center=(60.18, 21.65),
        bbox=(20.45, 59.75, 22.95, 60.65),
        description="Maritime littoral terrain with fragmented islands and ferry-dependent mobility.",
    ),
    "north-karelia": AOI(
        id="north-karelia",
        name="North Karelia",
        center=(62.75, 30.05),
        bbox=(28.2, 61.7, 31.7, 63.7),
        description="Forested lake district with road corridors and limited crossings.",
    ),
    "lapland": AOI(
        id="lapland",
        name="Lapland",
        center=(67.8, 26.1),
        bbox=(20.6, 66.0, 30.2, 69.4),
        description="Sparse arctic terrain with long logistics lines and weather exposure.",
    ),
}


def fixture_layers(aoi_id: str) -> dict[str, list[GeoFeature]]:
    now = datetime.now(timezone.utc)
    center_lat, center_lon = AOIS[aoi_id].center
    return {
        "terrain": [
            GeoFeature(
                id=f"{aoi_id}-terrain",
                geometry={
                    "type": "Polygon",
                    "coordinates": [[
                        [center_lon - 0.4, center_lat - 0.25],
                        [center_lon + 0.4, center_lat - 0.25],
                        [center_lon + 0.4, center_lat + 0.25],
                        [center_lon - 0.4, center_lat + 0.25],
                        [center_lon - 0.4, center_lat - 0.25],
                    ]],
                },
                timestamp=now,
                source="fixture:nls-style",
                confidence=0.72,
                layer_type="terrain",
                properties={"mobility": "mixed", "cover": "forest-heavy"},
            )
        ],
        "weather": [
            GeoFeature(
                id=f"{aoi_id}-weather",
                geometry={"type": "Point", "coordinates": [center_lon, center_lat]},
                timestamp=now,
                source="fixture:fmi-fallback",
                confidence=0.65,
                layer_type="weather",
                properties={
                    "temperature_c": -2 if aoi_id == "lapland" else 6,
                    "wind_mps": 11 if aoi_id == "lapland" else 7,
                    "visibility_km": 8,
                    "forecast": "gusty winds, scattered precipitation",
                },
            )
        ],
        "infrastructure": [
            GeoFeature(
                id=f"{aoi_id}-road",
                geometry={
                    "type": "LineString",
                    "coordinates": [
                        [center_lon - 0.45, center_lat - 0.18],
                        [center_lon, center_lat],
                        [center_lon + 0.46, center_lat + 0.18],
                    ],
                },
                timestamp=None,
                source="fixture:osm-style",
                confidence=0.78,
                layer_type="infrastructure",
                properties={"class": "primary", "name": "Main logistics corridor"},
            ),
            GeoFeature(
                id=f"{aoi_id}-bridge",
                geometry={"type": "Point", "coordinates": [center_lon + 0.05, center_lat + 0.02]},
                timestamp=None,
                source="fixture:osm-style",
                confidence=0.74,
                layer_type="infrastructure",
                properties={"kind": "bridge", "risk": "single crossing"},
            ),
        ],
        "telecom": [
            GeoFeature(
                id=f"{aoi_id}-cell",
                geometry={"type": "Point", "coordinates": [center_lon - 0.08, center_lat + 0.06]},
                timestamp=None,
                source="fixture:opencellid-style",
                confidence=0.55,
                layer_type="telecom",
                properties={"coverage": "civilian LTE", "confidence_note": "crowdsourced approximation"},
            )
        ],
        "demographics": [
            GeoFeature(
                id=f"{aoi_id}-population",
                geometry={"type": "Point", "coordinates": [center_lon + 0.11, center_lat - 0.04]},
                timestamp=now - timedelta(days=30),
                source="fixture:statistics-finland-style",
                confidence=0.7,
                layer_type="demographics",
                properties={"population_density_km2": 17 if aoi_id == "lapland" else 54},
            )
        ],
    }
