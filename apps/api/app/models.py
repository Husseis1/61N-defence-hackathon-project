from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class GeoFeature(BaseModel):
    id: str
    geometry: dict[str, Any]
    timestamp: datetime | None = None
    source: str
    confidence: float = Field(ge=0, le=1)
    layer_type: str
    properties: dict[str, Any] = Field(default_factory=dict)


class AOI(BaseModel):
    id: str
    name: str
    center: tuple[float, float]
    bbox: tuple[float, float, float, float]
    description: str


class SatellitePosition(BaseModel):
    id: str
    name: str
    latitude: float
    longitude: float
    altitude_km: float
    timestamp: datetime


class OverpassWindow(BaseModel):
    satellite_id: str
    aoi_id: str
    start: datetime
    end: datetime
    max_elevation_deg: float


class MissionBrief(BaseModel):
    objective: str | None = None
    forces: str | None = None
    roe: str | None = None
    timeline: str | None = None


class ChatRequest(BaseModel):
    message: str
    aoi_id: str
    brief: MissionBrief = Field(default_factory=MissionBrief)


class MapAction(BaseModel):
    type: Literal["route", "marker", "polygon", "highlight"]
    geometry: dict[str, Any]
    label: str
    style: dict[str, Any] = Field(default_factory=dict)


class MissionPlan(BaseModel):
    summary: str
    assessment: dict[str, Any]
    map_actions: list[MapAction]


class ChatResponse(BaseModel):
    reply: str
    brief: MissionBrief
    ready_for_plan: bool
    plan: MissionPlan | None = None
