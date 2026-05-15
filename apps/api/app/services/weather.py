from __future__ import annotations

from datetime import datetime, timezone

import httpx

from ..models import GeoFeature


async def fetch_weather(aoi_id: str, lat: float, lon: float) -> list[GeoFeature]:
    url = "https://opendata.fmi.fi/wfs"
    params = {
        "service": "WFS",
        "version": "2.0.0",
        "request": "getFeature",
        "storedquery_id": "fmi::forecast::harmonie::surface::point::multipointcoverage",
        "latlon": f"{lat},{lon}",
    }
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
        return [
            GeoFeature(
                id=f"{aoi_id}-weather-live",
                geometry={"type": "Point", "coordinates": [lon, lat]},
                timestamp=datetime.now(timezone.utc),
                source="FMI Open Data WFS",
                confidence=0.9,
                layer_type="weather",
                properties={
                    "status": "live-source-reachable",
                    "raw_format": "xml",
                    "note": "Prototype confirms FMI reachability; richer GML parsing is the next ingestion step.",
                },
            )
        ]
    except Exception:
        return []
