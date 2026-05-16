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
  MissionBrief,
  MissionChatResponse,
  MissionContextSummary,
  MissionDraftUpdate,
  MissionPlanningStatus,
  MissionPlan,
  ScenarioPlayback,
} from "@ipb/shared";

const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

const bboxQ = (b: BBox) => `bbox=${b.join(",")}`;

export const api = {
  status: () => getJson<{ sources: DataSourceStatus[] }>("/api/status"),
  osm: (layer: "roads" | "bridges" | "tunnels" | "infrastructure" | "landuse", bbox: BBox) =>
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
