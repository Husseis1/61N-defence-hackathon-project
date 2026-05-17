import type { Hono } from "hono";
import type { BBox, OsmFeatureCollection } from "@ipb/shared";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";
import { overpassQuery } from "../lib/overpass.js";
import type { OverpassElement } from "../lib/overpass.js";

/** Calculate bbox area in square degrees. */
function bboxArea(bbox: BBox): number {
  return (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]);
}

/**
 * Adaptive road highway filter: simplify for large bboxes to avoid Overpass 502s.
 */
function roadHighwayFilter(bbox: BBox): string {
  const area = bboxArea(bbox);
  if (area > 3.0) return "motorway|trunk|primary";
  if (area > 1.5) return "motorway|trunk|primary|secondary|tertiary";
  return "motorway|trunk|primary|secondary|tertiary|unclassified|residential";
}

function landuseFilter(bbox: BBox): string {
  const area = bboxArea(bbox);
  if (area > 1.5) return "forest|industrial|wetland|military";
  return "forest|residential|industrial|farmland|wetland|military";
}

function waterwayFilter(bbox: BBox): string {
  const area = bboxArea(bbox);
  if (area > 1.5) return "river|canal";
  return "river|stream|canal|drain";
}

/** Element cap for large-area geometry queries. */
function geomLimit(bbox: BBox): string {
  return bboxArea(bbox) > 1.5 ? "out geom 5000;" : "out geom;";
}

/**
 * Overpass QL templates for the primary IPB infrastructure categories.
 * Queries adapt to bbox size to keep Overpass under quota.
 */
const QUERIES = {
  roads: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["highway"~"^(${roadHighwayFilter(bbox)})$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    ${geomLimit(bbox)}
  `,
  bridges: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["bridge"="yes"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["bridge"="yes"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    ${geomLimit(bbox)}
  `,
  tunnels: (bbox: BBox) => `
    [out:json][timeout:25];
    (
      way["tunnel"="yes"]["highway"~"^(${roadHighwayFilter(bbox)})$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    ${geomLimit(bbox)}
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
      node["amenity"="drinking_water"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["man_made"~"^(water_tower|water_works|reservoir_covered)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      node["military"~"^(barracks|bunker|danger_area|naval_base|airfield|range|checkpoint)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      way["military"~"^(barracks|danger_area|naval_base|airfield|range)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    out center;
  `,
  landuse: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["landuse"~"^(${landuseFilter(bbox)})$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      way["natural"~"^(water|wood|wetland|bare_rock)$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    ${geomLimit(bbox)}
  `,
  waterways: (bbox: BBox) => `
    [out:json][timeout:60];
    (
      way["waterway"~"^(${waterwayFilter(bbox)})$"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
      relation["waterway"="river"](${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]});
    );
    ${geomLimit(bbox)}
  `,
} as const;

function overpassToGeoJson(data: { elements: OverpassElement[] }): Feature<Geometry>[] {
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
      // Detect closed ways (first === last coordinate) → return as Polygon so
      // deck.gl GeoJsonLayer can fill them. Open ways (roads, waterways) stay as LineString.
      const isClosed =
        coords.length >= 4 &&
        coords[0][0] === coords[coords.length - 1][0] &&
        coords[0][1] === coords[coords.length - 1][1];
      features.push({
        type: "Feature",
        id: `way/${el.id}`,
        properties: { osm_id: el.id, osm_type: "way", ...(el.tags ?? {}) },
        geometry: isClosed
          ? { type: "Polygon", coordinates: [coords] }
          : { type: "LineString", coordinates: coords },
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

      const raw = await overpassQuery(QUERIES[layer](bbox));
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
