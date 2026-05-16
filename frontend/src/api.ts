import type {
  AisVessel,
  CellTowerAnalysis,
  ChokepointAnalysis,
  DataSourceStatus,
  DigiroadAnalysis,
  FlightsResponse,
  LightTableEntry,
  McooAnalysis,
  OsmFeatureCollection,
  PopulationAnalysis,
  SatelliteAnalysis,
  WeatherAnalysis,
  BBox,
  MissionBrief,
  MissionChatResponse,
  MissionContextSummary,
  MissionDraftUpdate,
  MissionPlanningStatus,
  MissionPlan,
  ScenarioPlayback,
} from "@ipb/shared";

const BASE = ""; // proxied via Vite dev server / same-origin in prod

export interface ViewshedCell {
  lat: number;
  lon: number;
  elevation: number;
  visible: boolean;
}

export interface ViewshedAnalysis {
  observer: { lat: number; lon: number; elevation: number; height: number };
  cells: ViewshedCell[];
  visibleCount: number;
  totalCount: number;
  visiblePct: number;
  maxRange: number;
  gridResolution: number;
  source: string;
  retrievedAt: string;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}${path}`, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

const bboxQ = (b: BBox) => `bbox=${b.join(",")}`;

export const api = {
  status: (signal?: AbortSignal) => getJson<{ sources: DataSourceStatus[] }>("/api/status", signal),
  osm: (layer: "roads" | "bridges" | "tunnels" | "infrastructure" | "landuse" | "waterways", bbox: BBox, signal?: AbortSignal) =>
    getJson<OsmFeatureCollection>(`/api/osm/${layer}?${bboxQ(bbox)}`, signal),
  weather: (bbox: BBox, signal?: AbortSignal) => getJson<WeatherAnalysis>(`/api/weather?${bboxQ(bbox)}`, signal),
  light: (bbox: BBox, days = 5, signal?: AbortSignal) =>
    getJson<{ table: LightTableEntry[] }>(`/api/light?${bboxQ(bbox)}&days=${days}`, signal),
  ais: (bbox: BBox, signal?: AbortSignal) =>
    getJson<{ vessels: AisVessel[]; totalCached: number }>(`/api/ais/vessels?${bboxQ(bbox)}`, signal),
  satellite: (bbox: BBox, days = 3, signal?: AbortSignal) =>
    getJson<SatelliteAnalysis>(`/api/satellite/passes?${bboxQ(bbox)}&days=${days}&minEl=10`, signal),
  population: (bbox: BBox, signal?: AbortSignal) =>
    getJson<PopulationAnalysis>(`/api/population?${bboxQ(bbox)}`, signal),
  mcoo: (bbox: BBox, resolution?: number, signal?: AbortSignal) =>
    getJson<McooAnalysis>(
      `/api/mcoo?${bboxQ(bbox)}${resolution ? `&resolution=${resolution}` : ""}`, signal
    ),
  digiroad: (bbox: BBox, signal?: AbortSignal) =>
    getJson<DigiroadAnalysis>(`/api/digiroad?${bboxQ(bbox)}`, signal),
  chokepoints: (bbox: BBox, signal?: AbortSignal) =>
    getJson<ChokepointAnalysis>(`/api/chokepoints?${bboxQ(bbox)}`, signal),
  celltowers: (bbox: BBox, signal?: AbortSignal) =>
    getJson<CellTowerAnalysis>(`/api/celltowers?${bboxQ(bbox)}`, signal),
  flights: (bbox: BBox, signal?: AbortSignal) =>
    getJson<FlightsResponse>(`/api/flights?${bboxQ(bbox)}`, signal),
  viewshed: (lat: number, lon: number, radius = 5000, height = 2, signal?: AbortSignal) =>
    getJson<ViewshedAnalysis>(`/api/viewshed?lat=${lat}&lon=${lon}&radius=${radius}&height=${height}`, signal),
  chat: async (message: string, brief: MissionBrief, context: MissionContextSummary) => {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, brief, context }),
    });
    if (!res.ok) throw new Error(`/api/chat -> HTTP ${res.status}`);
    return (await res.json()) as MissionChatResponse;
  },
  chatStream: async (
    message: string,
    brief: MissionBrief,
    context: MissionContextSummary,
    mode: "plan" | "chat",
    onStatus: (status: MissionPlanningStatus) => void,
    onDraft: (draft: MissionDraftUpdate) => void,
  ) => {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, brief, context, mode }),
    });
    if (!res.ok) throw new Error(`/api/chat/stream -> HTTP ${res.status}`);
    const reader = res.body?.getReader();
    if (!reader) throw new Error("Streaming response body unavailable");
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        const event = chunk.match(/^event: (.+)$/m)?.[1];
        const data = chunk.match(/^data: (.+)$/m)?.[1];
        if (!event || !data) continue;
        const parsed = JSON.parse(data);
        if (event === "status") onStatus(parsed as MissionPlanningStatus);
        if (event === "draft") onDraft(parsed as MissionDraftUpdate);
        if (event === "result") return parsed as MissionChatResponse;
      }
    }
    throw new Error("Chat stream ended without a result");
  },
  playback: async (brief: MissionBrief, context: MissionContextSummary, plan: MissionPlan) => {
    const res = await fetch("/api/chat/playback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief, context, plan }),
    });
    if (!res.ok) throw new Error(`/api/chat/playback -> HTTP ${res.status}`);
    return (await res.json()) as ScenarioPlayback;
  },
};

export type { MissionBrief, MissionContextSummary, MissionDraftUpdate, MissionPlan, MissionPlanningStatus };
