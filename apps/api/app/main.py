from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .data import AOIS, fixture_layers
from .models import ChatRequest, GeoFeature
from .services.planner import build_plan, handle_chat
from .services.satellites import current_positions, overpasses
from .services.weather import fetch_weather

app = FastAPI(title="IPB OSINT API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/aois")
def get_aois():
    return list(AOIS.values())


@app.get("/api/layers/{aoi_id}")
async def get_layers(aoi_id: str) -> dict[str, list[GeoFeature]]:
    if aoi_id not in AOIS:
        raise HTTPException(status_code=404, detail="Unknown AOI")
    layers = fixture_layers(aoi_id)
    live_weather = await fetch_weather(aoi_id, *AOIS[aoi_id].center)
    if live_weather:
        layers["weather"] = live_weather
    return layers


@app.get("/api/satellites/{aoi_id}")
def get_satellites(aoi_id: str):
    if aoi_id not in AOIS:
        raise HTTPException(status_code=404, detail="Unknown AOI")
    return {
        "positions": current_positions(),
        "overpasses": overpasses(AOIS[aoi_id]),
    }


@app.get("/api/context/{aoi_id}")
async def get_context(aoi_id: str):
    if aoi_id not in AOIS:
        raise HTTPException(status_code=404, detail="Unknown AOI")
    return {
        "aoi": AOIS[aoi_id],
        "layers": await get_layers(aoi_id),
        "satellites": get_satellites(aoi_id),
    }


@app.post("/api/chat")
def post_chat(payload: ChatRequest):
    if payload.aoi_id not in AOIS:
        raise HTTPException(status_code=404, detail="Unknown AOI")
    return handle_chat(payload)


@app.get("/api/plan/{aoi_id}")
def get_plan(aoi_id: str):
    if aoi_id not in AOIS:
        raise HTTPException(status_code=404, detail="Unknown AOI")
    return build_plan(aoi_id)
