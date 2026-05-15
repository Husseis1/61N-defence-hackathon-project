from __future__ import annotations

from ..data import AOIS
from ..models import ChatRequest, ChatResponse, MapAction, MissionBrief, MissionPlan

REQUIRED_FIELDS = ("objective", "forces", "roe", "timeline")


def update_brief(message: str, brief: MissionBrief) -> MissionBrief:
    lowered = message.lower()
    data = brief.model_dump()
    if any(word in lowered for word in ("objective", "secure", "defend", "interdict", "recon")):
        data["objective"] = message
    if any(word in lowered for word in ("platoon", "company", "drones", "uav", "forces", "team")):
        data["forces"] = message
    if any(word in lowered for word in ("roe", "rules of engagement", "civilian", "weapons free", "weapons hold")):
        data["roe"] = message
    if any(word in lowered for word in ("today", "tomorrow", "hours", "days", "timeline", "before", "by ")) or any(ch.isdigit() for ch in message):
        data["timeline"] = message
    return MissionBrief(**data)


def missing_fields(brief: MissionBrief) -> list[str]:
    return [field for field in REQUIRED_FIELDS if not getattr(brief, field)]


def build_plan(aoi_id: str) -> MissionPlan:
    aoi = AOIS[aoi_id]
    lat, lon = aoi.center
    return MissionPlan(
        summary=(
            f"{aoi.name} favors deliberate movement along known corridors. "
            "Use forest cover for concealment, avoid predictable single-crossing points, "
            "and time exposed activity around surveillance and weather windows."
        ),
        assessment={
            "mobility": "Road corridors provide speed; off-road movement is slower in forested and wet ground.",
            "defense": "Tree cover and water obstacles support layered defense and channelization.",
            "weather": "Wind and visibility can reduce drone reliability and sensor performance.",
            "logistics": "Bridges and sparse trunk roads are the main chokepoints.",
            "civilian_presence": "Civilian activity clusters near settlements and transport corridors.",
        },
        map_actions=[
            MapAction(
                type="route",
                geometry={
                    "type": "LineString",
                    "coordinates": [[lon - 0.45, lat - 0.18], [lon, lat], [lon + 0.46, lat + 0.18]],
                },
                label="Primary logistics corridor",
                style={"color": "#f59e0b"},
            ),
            MapAction(
                type="marker",
                geometry={"type": "Point", "coordinates": [lon + 0.05, lat + 0.02]},
                label="Bridge chokepoint",
                style={"color": "#ef4444"},
            ),
            MapAction(
                type="polygon",
                geometry={
                    "type": "Polygon",
                    "coordinates": [[
                        [lon - 0.18, lat - 0.12],
                        [lon + 0.16, lat - 0.12],
                        [lon + 0.16, lat + 0.14],
                        [lon - 0.18, lat + 0.14],
                        [lon - 0.18, lat - 0.12],
                    ]],
                },
                label="Defensive preparation area",
                style={"color": "#22c55e"},
            ),
        ],
    )


def handle_chat(payload: ChatRequest) -> ChatResponse:
    brief = update_brief(payload.message, payload.brief)
    missing = missing_fields(brief)
    if missing:
        prompts = {
            "objective": "What is the mission objective?",
            "forces": "What forces and enablers are available?",
            "roe": "What are the rules of engagement and civilian constraints?",
            "timeline": "What is the required timeline?",
        }
        return ChatResponse(
            reply=prompts[missing[0]],
            brief=brief,
            ready_for_plan=False,
        )
    return ChatResponse(
        reply="Mission brief complete. I generated an initial IPB-informed plan from the visible map context.",
        brief=brief,
        ready_for_plan=True,
        plan=build_plan(payload.aoi_id),
    )
