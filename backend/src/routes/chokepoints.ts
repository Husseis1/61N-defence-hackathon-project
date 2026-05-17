import type { Hono } from "hono";
import type { BBox, ChokepointAnalysis } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";
import { isFinlandBbox } from "../lib/statfi.js";
import {
  fetchMmlRoads,
  fetchOsmRoads as fetchOsmDigiroadRoads,
  type DigiroadSegment,
} from "./digiroad.js";
import { buildRoadGraph, computeChokepoints } from "../lib/chokepoints.js";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

const ROAD_CLASS_MAP: Record<number, string> = {
  1: "Motorway",
  2: "Trunk road",
  3: "Regional main road",
  4: "Regional road",
  5: "Connecting road",
  6: "Street",
  7: "Private road",
  8: "Forest road",
};

const ROAD_CLASS_SPEED: Record<number, number> = {
  1: 120, 2: 100, 3: 80, 4: 60, 5: 50, 6: 40, 7: 30, 8: 20,
};

interface RoadForGraph {
  coordinates: [number, number][];
  roadName?: string;
  roadClass?: string;
  speedLimit?: number;
}

/**
 * Fetch roads from OSM Overpass for non-Finland areas.
 */
async function fetchOsmRoads(bbox: BBox): Promise<RoadForGraph[]> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const query = `
[out:json][timeout:30];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${minLat},${minLon},${maxLat},${maxLon});
);
out geom;`;

  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": "ipb-automation/0.1 (61N hackathon)",
    },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  const data = (await res.json()) as { elements: any[] };

  const speedMap: Record<string, number> = {
    motorway: 120, trunk: 100, primary: 80, secondary: 60,
    tertiary: 50, unclassified: 40, residential: 30,
  };

  const roads: RoadForGraph[] = [];
  for (const el of data.elements) {
    if (el.type !== "way" || !el.geometry?.length) continue;
    const tags = el.tags ?? {};
    const coords: [number, number][] = el.geometry.map((p: any) => [p.lon, p.lat]);
    roads.push({
      coordinates: coords,
      roadName: tags.name ?? tags.ref ?? undefined,
      roadClass: tags.highway,
      speedLimit: tags.maxspeed ? parseInt(tags.maxspeed, 10) : speedMap[tags.highway] ?? 50,
    });
  }
  return roads;
}

export function registerChokepointRoutes(app: Hono) {
  app.get("/api/chokepoints", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    try {
      const cacheKey = TtlCache.key("chokepoints", c.req.query("bbox"));
      const cached = cache.get<ChokepointAnalysis>(cacheKey);
      if (cached) {
        sourceTracker.mark("chokepoint-analysis", "available", `cached · ${cached.nodes.length} chokepoints`);
        return c.json(cached);
      }

      let roadSegments: RoadForGraph[];
      let source: string;
      let status: "available" | "partial" = "available";
      let message: string | undefined;
      let fallbackUsed: string | undefined;

      if (isFinlandBbox(bbox)) {
        // Prefer MML road data for Finland, with OSM fallback if MML is unavailable.
        let segments: DigiroadSegment[];
        if (!process.env.API_KEY_MML) {
          segments = await fetchOsmDigiroadRoads(bbox);
          status = "partial";
          message = "API_KEY_MML not configured";
          fallbackUsed = "OpenStreetMap roads";
          source = "osm-overpass+betweenness";
        } else {
          try {
            segments = await fetchMmlRoads(bbox);
            source = "mml-tieviiva+betweenness";
          } catch (err) {
            segments = await fetchOsmDigiroadRoads(bbox);
            status = "partial";
            message = err instanceof Error ? err.message : String(err);
            fallbackUsed = "OpenStreetMap roads";
            source = "osm-overpass+betweenness";
          }
        }
        roadSegments = segments.map((s) => ({
          coordinates: s.geometry,
          roadName: s.roadClassDesc,
          roadClass: ROAD_CLASS_MAP[s.roadClass] ?? `Class ${s.roadClass}`,
          speedLimit: s.speedLimit ?? ROAD_CLASS_SPEED[s.roadClass] ?? 50,
        }));
      } else {
        // Use OSM roads for worldwide
        roadSegments = await fetchOsmRoads(bbox);
        source = "osm-overpass+betweenness";
      }

      if (roadSegments.length === 0) {
        sourceTracker.mark("chokepoint-analysis", "partial", "No road data available");
        const empty: ChokepointAnalysis = {
          nodes: [],
          edges: [],
          graphStats: { totalNodes: 0, totalEdges: 0, components: 0 },
          source,
          retrievedAt: new Date().toISOString(),
        };
        return c.json(empty);
      }

      const graph = buildRoadGraph(roadSegments);
      const topN = Math.min(25, Math.max(10, Math.floor(graph.order / 20)));
      const analysis = computeChokepoints(graph, topN);
      analysis.source = source;

      sourceTracker.mark(
        "chokepoint-analysis",
        status,
        message ?? `${analysis.nodes.length} chokepoints from ${analysis.graphStats.totalNodes} nodes, ${analysis.graphStats.totalEdges} edges`,
        fallbackUsed,
      );

      cache.set(cacheKey, analysis, TTL.CHOKEPOINTS);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("chokepoint-analysis", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
