import type { Hono } from "hono";
import type { BBox, OsmFeatureCollection } from "@ipb/shared";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

/**
 * Overpass QL templates for the four primary IPB infrastructure categories.
 * Kept small and focused so the free Overpass instance stays under quota.
 */
const QUERIES = {
  roads: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out geom;
  `,
  bridges: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["bridge"="yes"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["bridge"="yes"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out geom;
  `,
  /** Highway segments tagged `tunnel=yes` (same road classes as `roads` for comparable load). */
  tunnels: (bbox: BBox) => `
    [out:json][timeout:25];
    (
      way["tunnel"="yes"]["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out geom;
  `,
  infrastructure: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      node["amenity"~"^(hospital|clinic|fire_station|police|fuel)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["power"~"^(plant|substation|tower|generator)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      way["power"="plant"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["aeroway"="aerodrome"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      way["aeroway"="aerodrome"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["man_made"="communications_tower"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out center;
  `,
  landuse: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["landuse"~"^(forest|residential|industrial|farmland|wetland|military)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      way["natural"~"^(water|wood|wetland|bare_rock)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out geom;
  `,
} as const;

type OverpassElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};

type OverpassResponse = {
  elements: OverpassElement[];
};

function overpassToGeoJson(data: OverpassResponse): Feature<Geometry>[] {
  const features: Feature<Geometry>[] = [];
  for (const el of data.elements) {
    if (el.type === "node" && el.lat != null && el.lon != null) {
      features.push({
        type: "Feature",
        id: `node/${el.id}`,
        properties: { osm_id: el.id, osm_type: "node", ...(el.tags ?? {}) },
        geometry: { type: "Point", coordinates: [el.lon, el.lat] },
      });
    } else if (el.type === "way" && el.geometry?.length) {
      const coords = el.geometry.map((p) => [p.lon, p.lat]);
      // Closed ways = polygons when first==last; for simplicity treat all as LineString.
      // Land-use polygons are still useful as outlines for the hackathon demo.
      features.push({
        type: "Feature",
        id: `way/${el.id}`,
        properties: { osm_id: el.id, osm_type: "way", ...(el.tags ?? {}) },
        geometry: { type: "LineString", coordinates: coords },
      });
    } else if (el.type === "way" && el.center) {
      // `out center` returns centroid instead of full geometry — treat as Point.
      features.push({
        type: "Feature",
        id: `way/${el.id}`,
        properties: { osm_id: el.id, osm_type: "way", ...(el.tags ?? {}) },
        geometry: { type: "Point", coordinates: [el.center.lon, el.center.lat] },
      });
    }
  }
  return features;
}

async function fetchOverpass(query: string): Promise<OverpassResponse> {
  // Retry with exponential backoff on 429 / 502 / 504.
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * attempt));
    try {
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
      if (res.status === 429 || res.status === 502 || res.status === 504) {
        lastErr = new Error(`Overpass HTTP ${res.status}`);
        continue;
      }
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      return (await res.json()) as OverpassResponse;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error("Overpass fetch failed");
}

export function registerOsmRoutes(app: Hono) {
  app.get("/api/osm/:layer", async (c) => {
    const layer = c.req.param("layer") as keyof typeof QUERIES;
    const bboxParam = c.req.query("bbox");

    if (!QUERIES[layer]) {
      return c.json({ error: `unknown layer: ${layer}` }, 400);
    }
    const bbox = parseBbox(bboxParam);
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    try {
      const cacheKey = TtlCache.key("osm", layer, bboxParam);
      const cached = cache.get<OsmFeatureCollection>(cacheKey);
      if (cached) {
        sourceTracker.mark("osm-overpass", "available", `cached · ${cached.meta.elementCount} features`);
        return c.json(cached);
      }

      const raw = await fetchOverpass(QUERIES[layer](bbox));
      const features = overpassToGeoJson(raw);
      sourceTracker.mark(
        "osm-overpass",
        features.length > 0 ? "available" : "partial",
        `${features.length} features for layer=${layer}`,
      );

      const fc: OsmFeatureCollection = {
        type: "FeatureCollection",
        features,
        meta: {
          bbox,
          retrievedAt: new Date().toISOString(),
          elementCount: features.length,
        },
      } as OsmFeatureCollection;
      cache.set(cacheKey, fc, TTL.OSM);
      return c.json(fc);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const existing = sourceTracker.get("osm-overpass");
      sourceTracker.mark(
        "osm-overpass",
        existing?.status === "available" || existing?.status === "partial" ? "partial" : "unavailable",
        msg,
      );
      return c.json({ error: msg }, 502);
    }
  });
}
