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
  heightLimit?: number;
  maxAxleLoad?: number;
  material?: string;
  structure?: string;
  lanes?: number;
  surface?: string;
  ref?: string;
  operator?: string;
}

export interface DigiroadTunnel {
  id: string;
  name?: string;
  geometry: [number, number][];
  center: [number, number];
  heightLimit?: number;
  widthLimit?: number;
  weightLimit?: number;
  length?: number;
  lanes?: number;
  surface?: string;
  tunnelType?: string;
}

export interface RailSegment {
  id: string;
  name?: string;
  geometry: [number, number][];
  usage?: string;
  electrified?: string;
  gauge?: number;
  maxSpeed?: number;
  operator?: string;
  isBridge?: boolean;
  isTunnel?: boolean;
}

export interface RailStation {
  id: string;
  name?: string;
  lat: number;
  lon: number;
  operator?: string;
  platforms?: number;
  usage?: string;
  isHalt?: boolean;
}

export interface DigiroadAnalysis {
  segments: DigiroadSegment[];
  bridges: DigiroadBridge[];
  tunnels: DigiroadTunnel[];
  railSegments: RailSegment[];
  railStations: RailStation[];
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
    signal: AbortSignal.timeout(90_000),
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
 * Fetch bridges from MML's rakennelma (structures) collection.
 * MML kohdeluokka 45700 = bridge (silta).
 * kulkutapa: 1 = road, 2 = rail, 3 = pedestrian.
 * These are authoritative positions from the Finnish National Land Survey but
 * lack restriction data (load capacity, height limits, etc.).
 */
async function fetchMmlBridges(bbox: BBox): Promise<DigiroadBridge[]> {
  const key = getMmlApiKey();
  if (!key) return [];

  const [minLon, minLat, maxLon, maxLat] = bbox;
  const bboxStr = `${minLon},${minLat},${maxLon},${maxLat}`;
  const bridges: DigiroadBridge[] = [];
  let url: string | null =
    `${MML_API_BASE}/collections/rakennelma/items?f=json&bbox=${bboxStr}&limit=1000&crs=http://www.opengis.net/def/crs/EPSG/0/4326`;

  let pages = 0;
  while (url && pages < 5) {
    pages++;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: "application/geo+json",
        Authorization: `Basic ${btoa(key + ":")}`,
      },
    });
    if (!res.ok) break;
    const data = (await res.json()) as any;

    for (const f of data.features ?? []) {
      const props = f.properties ?? {};
      const geom = f.geometry;
      if (!geom?.coordinates) continue;

      // MML returns coordinates as [lat, lon] — swap to [lon, lat]
      const coords: [number, number][] =
        geom.type === "MultiLineString"
          ? (geom.coordinates as number[][][]).flat().map((c: number[]) => [c[1], c[0]])
          : (geom.coordinates as number[][]).map((c: number[]) => [c[1], c[0]]);

      const center = geometryCenter(coords);
      const kulkutapa = props.kulkutapa ?? 1; // 1=road, 2=rail

      bridges.push({
        id: `mml/${props.mtk_id ?? f.id}`,
        name: undefined,
        lat: center[1],
        lon: center[0],
        loadCapacity: undefined,
        length: undefined,
        width: undefined,
        condition: undefined,
        heightLimit: undefined,
        maxAxleLoad: undefined,
        material: undefined,
        structure: kulkutapa === 2 ? "railway bridge" : undefined,
        lanes: undefined,
        surface: undefined,
        ref: undefined,
        operator: "MML / Maanmittauslaitos",
      });
    }

    const nextLink = (data.links ?? []).find(
      (l: any) => l.rel === "next" && l.type?.includes("json"),
    );
    url = nextLink?.href ?? null;
  }

  return bridges;
}

/**
 * Merge MML bridges (authoritative positions) with OSM bridges (restriction data).
 * If an OSM bridge is within ~50m of an MML bridge, the OSM restriction data is
 * applied to the MML bridge. OSM-only bridges are kept as well.
 */
function mergeBridges(mmlBridges: DigiroadBridge[], osmBridges: DigiroadBridge[]): DigiroadBridge[] {
  const merged: DigiroadBridge[] = [];
  const usedOsm = new Set<string>();

  for (const mml of mmlBridges) {
    // Find the closest OSM bridge within ~50m
    let bestOsm: DigiroadBridge | null = null;
    let bestDist = Infinity;
    for (const osm of osmBridges) {
      const d = haversineM(mml.lat, mml.lon, osm.lat, osm.lon);
      if (d < 50 && d < bestDist) {
        bestDist = d;
        bestOsm = osm;
      }
    }

    if (bestOsm) {
      usedOsm.add(bestOsm.id);
      merged.push({
        ...mml,
        // Take name and restrictions from OSM if available
        name: bestOsm.name ?? mml.name,
        loadCapacity: bestOsm.loadCapacity ?? mml.loadCapacity,
        length: bestOsm.length ?? mml.length,
        width: bestOsm.width ?? mml.width,
        heightLimit: bestOsm.heightLimit ?? mml.heightLimit,
        maxAxleLoad: bestOsm.maxAxleLoad ?? mml.maxAxleLoad,
        condition: bestOsm.condition ?? mml.condition,
        material: bestOsm.material ?? mml.material,
        structure: bestOsm.structure ?? mml.structure,
        lanes: bestOsm.lanes ?? mml.lanes,
        surface: bestOsm.surface ?? mml.surface,
        ref: bestOsm.ref ?? mml.ref,
        operator: mml.operator, // Keep MML attribution
      });
    } else {
      merged.push(mml);
    }
  }

  // Add OSM-only bridges (not matched to any MML bridge)
  for (const osm of osmBridges) {
    if (!usedOsm.has(osm.id)) {
      merged.push(osm);
    }
  }

  return merged;
}

/** Parse a numeric value from OSM tags, trying multiple aliases. */
function normalizeNumeric(tags: Record<string, string>, ...aliases: string[]): number | undefined {
  for (const key of aliases) {
    const v = tags[key];
    if (v != null) {
      const n = parseFloat(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

/** Compute the midpoint of a coordinate array. */
function geometryCenter(coords: [number, number][]): [number, number] {
  if (coords.length === 0) return [0, 0];
  const mid = Math.floor(coords.length / 2);
  return coords[mid];
}

interface TransportInfra {
  bridges: DigiroadBridge[];
  tunnels: DigiroadTunnel[];
  railSegments: RailSegment[];
  railStations: RailStation[];
}

/**
 * Fetch bridges, tunnels, and railways from OSM Overpass in one batched query.
 * Also fetches ways with explicit weight/height restrictions to enrich bridge data.
 */
async function fetchTransportInfraOverpass(bbox: BBox): Promise<TransportInfra> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const bb = `${minLat},${minLon},${maxLat},${maxLon}`;
  const query = `
[out:json][timeout:90];
(
  way["bridge"="yes"](${bb});
  way["man_made"="bridge"](${bb});
  way["tunnel"="yes"](${bb});
  way["man_made"="tunnel"](${bb});
  way["railway"~"^(rail|narrow_gauge)$"](${bb});
  node["railway"~"^(station|halt)$"](${bb});
  way["maxweight"](${bb});
  way["maxheight"](${bb});
  way["maxwidth"](${bb});
  way["maxaxleload"](${bb});
  way["maxlength"](${bb});
  node["barrier"="toll_booth"]["maxweight"](${bb});
  node["barrier"="toll_booth"]["maxheight"](${bb});
);
out geom tags;`;

  const empty: TransportInfra = { bridges: [], tunnels: [], railSegments: [], railStations: [] };

  try {
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "ipb-automation/0.1 (61N hackathon)",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return empty;
    const data = (await res.json()) as { elements: any[] };

    const bridges: DigiroadBridge[] = [];
    const tunnels: DigiroadTunnel[] = [];
    const railSegments: RailSegment[] = [];
    const railStations: RailStation[] = [];

    for (const el of data.elements) {
      const tags: Record<string, string> = el.tags ?? {};

      // --- Railway stations/halts (nodes) ---
      if (el.type === "node" && (tags.railway === "station" || tags.railway === "halt")) {
        if (el.lat == null || el.lon == null) continue;
        const platforms = parseInt(tags.platforms, 10);
        railStations.push({
          id: String(el.id),
          name: tags.name ?? tags["name:fi"] ?? undefined,
          lat: el.lat,
          lon: el.lon,
          operator: tags.operator ?? undefined,
          platforms: Number.isFinite(platforms) ? platforms : undefined,
          usage: tags.usage ?? undefined,
          isHalt: tags.railway === "halt",
        });
        continue;
      }

      // --- Ways: bridges, tunnels, or railways ---
      if (el.type !== "way" || !el.geometry?.length) continue;
      const coords: [number, number][] = el.geometry.map((p: any) => [p.lon, p.lat]);

      // Railway lines
      if (tags.railway === "rail" || tags.railway === "narrow_gauge") {
        const gauge = parseInt(tags.gauge, 10);
        const maxspeed = parseInt(tags.maxspeed, 10);
        railSegments.push({
          id: String(el.id),
          name: tags.name ?? tags.ref ?? undefined,
          geometry: coords,
          usage: tags.usage ?? undefined,
          electrified: tags.electrified ?? undefined,
          gauge: Number.isFinite(gauge) ? gauge : undefined,
          maxSpeed: Number.isFinite(maxspeed) ? maxspeed : undefined,
          operator: tags.operator ?? undefined,
          isBridge: !!tags.bridge,
          isTunnel: !!tags.tunnel,
        });
        continue;
      }

      // Tunnels
      if (tags.tunnel === "yes" || tags.man_made === "tunnel") {
        const len = normalizeNumeric(tags, "length", "length_m");
        tunnels.push({
          id: String(el.id),
          name: tags.name ?? tags["name:fi"] ?? undefined,
          geometry: coords,
          center: geometryCenter(coords),
          heightLimit: normalizeNumeric(tags, "maxheight", "max_height", "clearance", "height_limit_m"),
          widthLimit: normalizeNumeric(tags, "maxwidth", "max_width", "width"),
          weightLimit: normalizeNumeric(tags, "maxweight", "max_weight", "load_limit", "weight_limit_t"),
          length: len,
          lanes: (() => { const n = parseInt(tags.lanes, 10); return Number.isFinite(n) ? n : undefined; })(),
          surface: tags.surface ?? undefined,
          tunnelType: tags.tunnel !== "yes" ? tags.tunnel : (tags.man_made === "tunnel" ? "tunnel" : undefined),
        });
        continue;
      }

      // Bridges
      if (tags.bridge || tags.man_made === "bridge") {
        const center = geometryCenter(coords);
        bridges.push({
          id: String(el.id),
          name: tags.name ?? tags["name:fi"] ?? undefined,
          lat: center[1],
          lon: center[0],
          loadCapacity: normalizeNumeric(tags, "maxweight", "max_weight", "load_limit", "weight_limit_t"),
          length: normalizeNumeric(tags, "length", "length_m", "bridge_length"),
          width: normalizeNumeric(tags, "width", "width_m", "bridge_width"),
          heightLimit: normalizeNumeric(tags, "maxheight", "max_height", "clearance", "height_limit_m"),
          maxAxleLoad: normalizeNumeric(tags, "maxaxleload"),
          condition: tags.condition ?? undefined,
          material: tags.material ?? undefined,
          structure: tags["bridge:structure"] ?? undefined,
          lanes: (() => { const n = parseInt(tags.lanes, 10); return Number.isFinite(n) ? n : undefined; })(),
          surface: tags.surface ?? undefined,
          ref: tags.ref ?? undefined,
          operator: tags.operator ?? undefined,
        });
        continue;
      }

      // Ways with restriction tags (maxweight/maxheight/etc) that aren't bridges/tunnels/railways.
      // These typically represent roads crossing bridges or underpasses with restrictions.
      // Add them as "restriction points" in the bridge list so they show on the map.
      const hasRestriction = tags.maxweight || tags.maxheight || tags.maxwidth || tags.maxaxleload || tags.maxlength;
      if (hasRestriction && tags.highway) {
        const center = geometryCenter(coords);
        bridges.push({
          id: `restriction/${el.id}`,
          name: tags.name ?? tags["name:fi"] ?? tags.ref ?? `Restricted ${tags.highway}`,
          lat: center[1],
          lon: center[0],
          loadCapacity: normalizeNumeric(tags, "maxweight", "max_weight", "load_limit", "weight_limit_t"),
          length: normalizeNumeric(tags, "length", "length_m"),
          width: normalizeNumeric(tags, "width", "width_m"),
          heightLimit: normalizeNumeric(tags, "maxheight", "max_height", "clearance", "height_limit_m"),
          maxAxleLoad: normalizeNumeric(tags, "maxaxleload"),
          condition: undefined,
          material: undefined,
          structure: undefined,
          lanes: (() => { const n = parseInt(tags.lanes, 10); return Number.isFinite(n) ? n : undefined; })(),
          surface: tags.surface ?? undefined,
          ref: tags.ref ?? undefined,
          operator: tags.operator ?? undefined,
        });
      }
    }

    // Deduplicate bridges: a way tagged bridge=yes AND maxweight will appear once
    // since we `continue` after the bridge block. But restriction-only ways have
    // `restriction/` prefix so no dupes. Just in case, deduplicate by base ID.
    const seenBridgeIds = new Set<string>();
    const uniqueBridges = bridges.filter((b) => {
      const baseId = b.id.replace("restriction/", "");
      if (seenBridgeIds.has(baseId)) return false;
      seenBridgeIds.add(baseId);
      return true;
    });

    return { bridges: uniqueBridges, tunnels, railSegments, railStations };
  } catch (err) {
    console.warn("[digiroad] Transport infra fetch failed:", err instanceof Error ? err.message : err);
    return empty;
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
        tunnels: [],
        railSegments: [],
        railStations: [],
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
        sourceTracker.mark("vayla-digiroad", "available", `cached · ${cached.segments.length} segments, ${cached.bridges.length} bridges, ${cached.tunnels?.length ?? 0} tunnels`);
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
      const infra = await fetchTransportInfraOverpass(bbox);

      // Fetch authoritative bridge positions from MML (Finnish National Land Survey)
      // and merge with OSM bridge restriction data
      let finalBridges: DigiroadBridge[];
      let bridgeSource = "osm";
      try {
        const mmlBridges = await fetchMmlBridges(bbox);
        if (mmlBridges.length > 0) {
          finalBridges = mergeBridges(mmlBridges, infra.bridges);
          bridgeSource = `mml(${mmlBridges.length})+osm(${infra.bridges.length})`;
        } else {
          finalBridges = infra.bridges;
        }
      } catch {
        finalBridges = infra.bridges;
      }

      const totalRoadKm = computeRoadKm(segments);
      const roadClassBreakdown: Record<string, number> = {};
      for (const seg of segments) {
        const desc = seg.roadClassDesc;
        roadClassBreakdown[desc] = (roadClassBreakdown[desc] ?? 0) + 1;
      }

      sourceTracker.mark(
        "vayla-digiroad",
        status,
        message ?? `${segments.length} roads (${totalRoadKm.toFixed(0)} km), ${finalBridges.length} bridges [${bridgeSource}], ${infra.tunnels.length} tunnels, ${infra.railSegments.length} rail, ${infra.railStations.length} stations`,
        fallbackUsed,
      );

      const analysis: DigiroadAnalysis = {
        segments,
        bridges: finalBridges,
        tunnels: infra.tunnels,
        railSegments: infra.railSegments,
        railStations: infra.railStations,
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
