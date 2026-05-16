import type { Hono } from "hono";
import type { BBox } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";
import { isFinlandBbox } from "../lib/statfi.js";

// MML (Maanmittauslaitos / National Land Survey of Finland) OGC Features API
const MML_API_BASE = "https://avoin-paikkatieto.maanmittauslaitos.fi/maastotiedot/features/v1";
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

function getMmlApiKey(): string {
  return process.env.API_KEY_MML ?? "";
}

export interface DigiroadSegment {
  id: string;
  roadClass: number;
  roadClassDesc: string;
  speedLimit?: number;
  surfaceType?: string;
  geometry: [number, number][]; // [lon, lat][]
}

export interface DigiroadBridge {
  id: string;
  name?: string;
  lat: number;
  lon: number;
  loadCapacity?: number; // tonnes
  length?: number; // metres
  width?: number; // metres
  condition?: string;
}

export interface DigiroadAnalysis {
  segments: DigiroadSegment[];
  bridges: DigiroadBridge[];
  totalRoadKm: number;
  roadClassBreakdown: Record<string, number>;
  source: string;
  retrievedAt: string;
}

/**
 * MML kohdeluokka (feature class) codes for roads:
 *   12111 = Motorway
 *   12112 = Motorway, under construction
 *   12121 = Main road class I (valtatie)
 *   12122 = Main road class I, under construction
 *   12131 = Main road class II (kantatie)
 *   12132 = Main road class II, under construction
 *   12141 = Connecting road (seututie)
 *   12151 = Connecting road (yhdystie)
 *   12152 = Connecting road, under construction
 *   12211 = Street (katu)
 *   12312 = Cart road / forest road
 *   12313 = Winter road
 *   12316 = Private road
 *   12141 = Regional road
 */
const ROAD_CLASS_DESC: Record<number, string> = {
  12111: "Motorway",
  12112: "Motorway (u/c)",
  12121: "Trunk road (valtatie)",
  12122: "Trunk road (u/c)",
  12131: "Regional main road (kantatie)",
  12132: "Regional main road (u/c)",
  12141: "Regional road (seututie)",
  12151: "Connecting road (yhdystie)",
  12152: "Connecting road (u/c)",
  12211: "Street",
  12312: "Cart/forest road",
  12313: "Winter road",
  12316: "Private road",
};

/** Map MML kohdeluokka → simplified road class (1-8). */
function mmlToRoadClass(kohdeluokka: number): number {
  if (kohdeluokka === 12111 || kohdeluokka === 12112) return 1; // Motorway
  if (kohdeluokka === 12121 || kohdeluokka === 12122) return 2; // Trunk
  if (kohdeluokka === 12131 || kohdeluokka === 12132) return 3; // Regional main
  if (kohdeluokka === 12141) return 4; // Connecting (seututie)
  if (kohdeluokka === 12151 || kohdeluokka === 12152) return 5; // Minor connecting
  if (kohdeluokka === 12211) return 6; // Street
  if (kohdeluokka === 12316) return 7; // Private road
  if (kohdeluokka === 12312 || kohdeluokka === 12313) return 8; // Forest road
  return 7; // Default
}

const OSM_HIGHWAY_CLASS: Record<string, { roadClass: number; desc: string }> = {
  motorway: { roadClass: 1, desc: "Motorway" },
  trunk: { roadClass: 2, desc: "Trunk road" },
  primary: { roadClass: 3, desc: "Primary road" },
  secondary: { roadClass: 4, desc: "Secondary road" },
  tertiary: { roadClass: 5, desc: "Tertiary road" },
  residential: { roadClass: 6, desc: "Residential street" },
  unclassified: { roadClass: 7, desc: "Unclassified road" },
};

/**
 * Fetch road segments from MML OGC Features API (tieviiva collection).
 * Requires API_KEY_MML environment variable.
 */
export async function fetchMmlRoads(bbox: BBox): Promise<DigiroadSegment[]> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const bboxStr = `${minLon},${minLat},${maxLon},${maxLat}`;

  const segments: DigiroadSegment[] = [];
  let url: string | null =
    `${MML_API_BASE}/collections/tieviiva/items?f=json&bbox=${bboxStr}&limit=1000`;

  // Paginate through results (MML returns max 1000 per page)
  let pages = 0;
  while (url && pages < 5) {
    pages++;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: "application/geo+json",
        Authorization: `Basic ${btoa(getMmlApiKey() + ":")}`,
      },
    });

    if (!res.ok) throw new Error(`MML API HTTP ${res.status}`);
    const data = (await res.json()) as any;

    for (const f of data.features ?? []) {
      const props = f.properties ?? {};
      const geom = f.geometry;
      if (!geom?.coordinates) continue;

      const kohdeluokka: number = props.kohdeluokka ?? 12316;
      const roadClass = mmlToRoadClass(kohdeluokka);
      const coords: [number, number][] =
        geom.type === "MultiLineString"
          ? geom.coordinates.flat()
          : geom.coordinates ?? [];

      segments.push({
        id: String(props.mtk_id ?? f.id ?? segments.length),
        roadClass,
        roadClassDesc: ROAD_CLASS_DESC[kohdeluokka] ?? `Class ${kohdeluokka}`,
        surfaceType: props.paallyste === 1 ? "paved" : props.paallyste === 2 ? "gravel" : undefined,
        geometry: coords.map((c: number[]) => [c[0], c[1]]),
      });
    }

    // Follow "next" link if available
    const nextLink = (data.links ?? []).find(
      (l: any) => l.rel === "next" && l.type?.includes("json"),
    );
    url = nextLink?.href ?? null;
  }

  return segments;
}

/** Fetch road segments from OSM when MML is unavailable or not configured. */
export async function fetchOsmRoads(bbox: BBox): Promise<DigiroadSegment[]> {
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
  const segments: DigiroadSegment[] = [];
  for (const el of data.elements ?? []) {
    if (el.type !== "way" || !el.geometry?.length) continue;
    const tags = el.tags ?? {};
    const highway = OSM_HIGHWAY_CLASS[tags.highway];
    if (!highway) continue;
    const speedLimit = parseInt(tags.maxspeed, 10);

    segments.push({
      id: `osm/${el.id}`,
      roadClass: highway.roadClass,
      roadClassDesc: highway.desc,
      speedLimit: Number.isFinite(speedLimit) ? speedLimit : undefined,
      surfaceType: tags.surface ?? undefined,
      geometry: el.geometry.map((p: any) => [p.lon, p.lat]),
    });
  }
  return segments;
}

/**
 * Fetch bridge data from OSM Overpass (Finland bridges with maxweight/maxaxleload tags).
 */
async function fetchBridgesOverpass(bbox: BBox): Promise<DigiroadBridge[]> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const query = `
[out:json][timeout:30];
(
  way["bridge"="yes"](${minLat},${minLon},${maxLat},${maxLon});
  way["man_made"="bridge"](${minLat},${minLon},${maxLat},${maxLon});
);
out center;`;

  try {
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "ipb-automation/0.1",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { elements: any[] };
    const bridges: DigiroadBridge[] = [];

    for (const el of data.elements) {
      const lat = el.center?.lat ?? el.lat;
      const lon = el.center?.lon ?? el.lon;
      if (lat == null || lon == null) continue;

      const tags = el.tags ?? {};
      const maxweight = parseFloat(tags.maxweight);
      const maxaxleload = parseFloat(tags.maxaxleload);

      bridges.push({
        id: String(el.id),
        name: tags.name ?? tags["name:fi"] ?? undefined,
        lat,
        lon,
        loadCapacity: Number.isFinite(maxweight) ? maxweight : undefined,
        length: tags.length ? parseFloat(tags.length) : undefined,
        width: tags.width ? parseFloat(tags.width) : undefined,
        condition: tags.condition ?? undefined,
      });
    }
    return bridges;
  } catch {
    return [];
  }
}

/** Compute total road length in km from segments. */
function computeRoadKm(segments: DigiroadSegment[]): number {
  let totalM = 0;
  for (const seg of segments) {
    for (let i = 1; i < seg.geometry.length; i++) {
      const [lon1, lat1] = seg.geometry[i - 1];
      const [lon2, lat2] = seg.geometry[i];
      totalM += haversineM(lat1, lon1, lat2, lon2);
    }
  }
  return totalM / 1000;
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Route ──────────────────────────────────────────────────────────

export function registerDigiroadRoutes(app: Hono) {
  app.get("/api/digiroad", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    if (!isFinlandBbox(bbox)) {
      sourceTracker.mark("vayla-digiroad", "unavailable", "AO outside Finland");
      return c.json({
        segments: [],
        bridges: [],
        totalRoadKm: 0,
        roadClassBreakdown: {},
        source: "mml-tieviiva",
        retrievedAt: new Date().toISOString(),
      } satisfies DigiroadAnalysis);
    }

    try {
      const cacheKey = TtlCache.key("digiroad", c.req.query("bbox"));
      const cached = cache.get<DigiroadAnalysis>(cacheKey);
      if (cached) {
        sourceTracker.mark("vayla-digiroad", "available", `cached · ${cached.segments.length} segments, ${cached.bridges.length} bridges`);
        return c.json(cached);
      }

      let segments: DigiroadSegment[];
      let status: "available" | "partial" = "available";
      let message: string | undefined;
      let fallbackUsed: string | undefined;
      let source = "mml-tieviiva+osm-bridges";

      if (!getMmlApiKey()) {
        segments = await fetchOsmRoads(bbox);
        status = "partial";
        message = "API_KEY_MML not configured";
        fallbackUsed = "OpenStreetMap roads";
        source = "osm-roads+osm-bridges";
      } else {
        try {
          segments = await fetchMmlRoads(bbox);
        } catch (err) {
          segments = await fetchOsmRoads(bbox);
          status = "partial";
          message = err instanceof Error ? err.message : String(err);
          fallbackUsed = "OpenStreetMap roads";
          source = "osm-roads+osm-bridges";
        }
      }
      const bridges = await fetchBridgesOverpass(bbox);

      const totalRoadKm = computeRoadKm(segments);
      const roadClassBreakdown: Record<string, number> = {};
      for (const seg of segments) {
        const desc = seg.roadClassDesc;
        roadClassBreakdown[desc] = (roadClassBreakdown[desc] ?? 0) + 1;
      }

      sourceTracker.mark(
        "vayla-digiroad",
        status,
        message ?? `${segments.length} road segments (${totalRoadKm.toFixed(0)} km), ${bridges.length} bridges`,
        fallbackUsed,
      );

      const analysis: DigiroadAnalysis = {
        segments,
        bridges,
        totalRoadKm: Math.round(totalRoadKm * 10) / 10,
        roadClassBreakdown,
        source,
        retrievedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, analysis, TTL.TERRAIN);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("vayla-digiroad", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
