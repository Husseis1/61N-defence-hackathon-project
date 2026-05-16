import type {
  AisVessel,
  CellTowerAnalysis,
  ChokepointAnalysis,
  DataSourceStatus,
  DigiroadAnalysis,
  LightTableEntry,
  McooAnalysis,
  OsmFeatureCollection,
  PopulationAnalysis,
  SatelliteAnalysis,
  WeatherAnalysis,
  BBox,
} from "@ipb/shared";

const BASE = ""; // proxied via Vite dev server / same-origin in prod
const CHAT_BASE = import.meta.env.VITE_CHAT_API_BASE_URL ?? "http://localhost:8000";

export type MissionBrief = {
  objective?: string | null;
  forces?: string | null;
  roe?: string | null;
  timeline?: string | null;
};

export type MissionPlan = {
  summary: string;
};

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

const bboxQ = (b: BBox) => `bbox=${b.join(",")}`;

export const api = {
  status: () => getJson<{ sources: DataSourceStatus[] }>("/api/status"),
  osm: (layer: "roads" | "bridges" | "infrastructure" | "landuse", bbox: BBox) =>
    getJson<OsmFeatureCollection>(`/api/osm/${layer}?${bboxQ(bbox)}`),
  weather: (bbox: BBox) => getJson<WeatherAnalysis>(`/api/weather?${bboxQ(bbox)}`),
  light: (bbox: BBox, days = 5) =>
    getJson<{ table: LightTableEntry[] }>(`/api/light?${bboxQ(bbox)}&days=${days}`),
  ais: (bbox: BBox) =>
    getJson<{ vessels: AisVessel[]; totalCached: number }>(`/api/ais/vessels?${bboxQ(bbox)}`),
  satellite: (bbox: BBox, days = 3) =>
    getJson<SatelliteAnalysis>(`/api/satellite/passes?${bboxQ(bbox)}&days=${days}&minEl=10`),
  population: (bbox: BBox) =>
    getJson<PopulationAnalysis>(`/api/population?${bboxQ(bbox)}`),
  mcoo: (bbox: BBox, resolution?: number) =>
    getJson<McooAnalysis>(
      `/api/mcoo?${bboxQ(bbox)}${resolution ? `&resolution=${resolution}` : ""}`
    ),
  digiroad: (bbox: BBox) =>
    getJson<DigiroadAnalysis>(`/api/digiroad?${bboxQ(bbox)}`),
  chokepoints: (bbox: BBox) =>
    getJson<ChokepointAnalysis>(`/api/chokepoints?${bboxQ(bbox)}`),
  celltowers: (bbox: BBox) =>
    getJson<CellTowerAnalysis>(`/api/celltowers?${bboxQ(bbox)}`),
  chat: async (message: string, aoiId: string, brief: MissionBrief) => {
    const res = await fetch(`${CHAT_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, aoi_id: aoiId, brief }),
    });
    if (!res.ok) throw new Error(`/api/chat -> HTTP ${res.status}`);
    return (await res.json()) as {
      reply: string;
      brief: MissionBrief;
      ready_for_plan: boolean;
      plan?: MissionPlan;
    };
  },
};
