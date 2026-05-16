import type { AOI, GeoFeature, MissionBrief, MissionPlan, OverpassWindow, SatellitePosition } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export async function getAois(): Promise<AOI[]> {
  return fetch(`${API_BASE}/api/aois`).then((response) => response.json());
}

export async function getLayers(aoiId: string): Promise<Record<string, GeoFeature[]>> {
  return fetch(`${API_BASE}/api/layers/${aoiId}`).then((response) => response.json());
}

export async function getSatellites(aoiId: string): Promise<{
  positions: SatellitePosition[];
  overpasses: OverpassWindow[];
}> {
  return fetch(`${API_BASE}/api/satellites/${aoiId}`).then((response) => response.json());
}

export async function sendChat(message: string, aoiId: string, brief: MissionBrief) {
  return fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, aoi_id: aoiId, brief }),
  }).then((response) => response.json() as Promise<{
    reply: string;
    brief: MissionBrief;
    ready_for_plan: boolean;
    plan?: MissionPlan;
  }>);
}
