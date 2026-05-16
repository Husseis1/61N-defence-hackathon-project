import type { Hono } from "hono";
import type { BBox, McooCell, McooAnalysis, MobilityClass } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

const OPEN_TOPO_URL = "https://api.opentopodata.org/v1/eudem25m";
const OPEN_METEO_ELEVATION = "https://api.open-meteo.com/v1/elevation";
const OPEN_ELEVATION_URL = "https://api.open-elevation.com/api/v1/lookup";
const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

interface LandFeature {
  type: "water" | "wetland" | "forest" | "urban";
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

// ── Elevation ──────────────────────────────────────────────────────

/** Batch-fetch elevations from Open-Meteo (up to 100 coords per call). */
async function fetchElevationsOpenMeteo(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  const results: number[] = [];
  const BATCH = 300;
  for (let i = 0; i < points.length; i += BATCH) {
    const batch = points.slice(i, i + BATCH);
    const lats = batch.map((p) => p.lat.toFixed(5)).join(",");
    const lons = batch.map((p) => p.lon.toFixed(5)).join(",");
    const url = `${OPEN_METEO_ELEVATION}?latitude=${lats}&longitude=${lons}`;

    let res: Response | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * attempt));
      res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (res.status !== 429) break;
    }
    if (!res || !res.ok)
      throw new Error(`Open-Meteo Elevation HTTP ${res?.status ?? "unknown"}`);
    const data = (await res.json()) as { elevation: number[] };
    results.push(...data.elevation);
    // Small delay between batches to avoid 429 rate-limit.
    if (i + BATCH < points.length) await new Promise((r) => setTimeout(r, 50));
  }
  return results;
}

/** Fallback: fetch elevations from Open Elevation API (POST, batch). */
async function fetchElevationsOpenElevation(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  const results: number[] = [];
  const BATCH = 500;
  for (let i = 0; i < points.length; i += BATCH) {
    const batch = points.slice(i, i + BATCH);
    const body = JSON.stringify({
      locations: batch.map((p) => ({ latitude: p.lat, longitude: p.lon })),
    });
    const res = await fetch(OPEN_ELEVATION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Open Elevation HTTP ${res.status}`);
    const data = (await res.json()) as { results: { elevation: number }[] };
    results.push(...data.results.map((r) => r.elevation));
    if (i + BATCH < points.length) await new Promise((r) => setTimeout(r, 50));
  }
  return results;
}

/** Fetch elevations from OpenTopoData (EU-DEM 25 m). Returns null for ocean. */
async function fetchElevationsOpenTopo(
  points: { lat: number; lon: number }[],
): Promise<(number | null)[]> {
  const results: (number | null)[] = [];
  const BATCH = 100;
  for (let i = 0; i < points.length; i += BATCH) {
    const batch = points.slice(i, i + BATCH);
    const locations = batch
      .map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`)
      .join("|");
    const url = `${OPEN_TOPO_URL}?locations=${locations}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`OpenTopoData HTTP ${res.status}`);
    const data = (await res.json()) as {
      results: { elevation: number | null }[];
      status: string;
    };
    if (data.status !== "OK")
      throw new Error(`OpenTopoData status: ${data.status}`);
    results.push(...data.results.map((r) => r.elevation));
    // Rate limit: max 1 request / second.
    if (i + BATCH < points.length)
      await new Promise((r) => setTimeout(r, 1000));
  }
  return results;
}

/** Fetch elevations with automatic fallback chain:
 *  1. Open-Meteo  (fast, good for interactive viewport refreshes)
 *  2. OpenTopoData EU-DEM (slower, returns null for ocean)
 *  3. Open Elevation (last resort)
 */
async function fetchElevations(
  points: { lat: number; lon: number }[],
): Promise<(number | null)[]> {
  try {
    return await fetchElevationsOpenMeteo(points);
  } catch {
    try {
      return await fetchElevationsOpenTopo(points);
    } catch {
      return await fetchElevationsOpenElevation(points);
    }
  }
}

// ── Land cover ─────────────────────────────────────────────────────

/** Fetch land-cover feature bounding boxes from OSM via Overpass. */
async function fetchLandCover(bbox: BBox): Promise<LandFeature[]> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const query = `
[out:json][timeout:45];
(
  way["natural"="water"](${minLat},${minLon},${maxLat},${maxLon});
  way["natural"="wetland"](${minLat},${minLon},${maxLat},${maxLon});
  way["landuse"="forest"](${minLat},${minLon},${maxLat},${maxLon});
  way["natural"="wood"](${minLat},${minLon},${maxLat},${maxLon});
  way["landuse"="residential"](${minLat},${minLon},${maxLat},${maxLon});
  way["landuse"="industrial"](${minLat},${minLon},${maxLat},${maxLon});
  relation["natural"="water"](${minLat},${minLon},${maxLat},${maxLon});
  relation["landuse"="forest"](${minLat},${minLon},${maxLat},${maxLon});
  relation["natural"="wood"](${minLat},${minLon},${maxLat},${maxLon});
);
out bb;`;

  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": "ipb-automation/0.1",
    },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(50_000),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);

  const data = (await res.json()) as { elements: any[] };
  const features: LandFeature[] = [];

  for (const el of data.elements) {
    if (!el.bounds) continue;
    const tags = el.tags ?? {};
    let type: LandFeature["type"] | null = null;

    if (tags.natural === "water" || tags.waterway) type = "water";
    else if (tags.natural === "wetland") type = "wetland";
    else if (tags.landuse === "forest" || tags.natural === "wood") type = "forest";
    else if (tags.landuse === "residential" || tags.landuse === "industrial")
      type = "urban";

    if (type) {
      features.push({
        type,
        minLat: el.bounds.minlat,
        minLon: el.bounds.minlon,
        maxLat: el.bounds.maxlat,
        maxLon: el.bounds.maxlon,
      });
    }
  }
  return features;
}

// ── Classification helpers ─────────────────────────────────────────

/** Determine dominant land cover at a grid cell via AABB overlap with OSM features. */
function cellLandCover(
  lat: number,
  lon: number,
  halfSize: number,
  features: LandFeature[],
): string {
  const cMinLat = lat - halfSize;
  const cMaxLat = lat + halfSize;
  const cMinLon = lon - halfSize;
  const cMaxLon = lon + halfSize;

  let result = "open";
  for (const f of features) {
    if (f.minLat > cMaxLat || f.maxLat < cMinLat) continue;
    if (f.minLon > cMaxLon || f.maxLon < cMinLon) continue;
    // overlap found — use priority: water > wetland > forest > urban > open
    if (f.type === "water") return "water";
    if (f.type === "wetland" && result !== "water") result = "wetland";
    if (f.type === "forest" && result === "open") result = "forest";
    if (f.type === "urban" && result === "open") result = "urban";
  }
  return result;
}

/**
 * Classify mobility based on slope (degrees) and land cover.
 *
 * Doctrine-derived thresholds (FM 5-33 / ATP 2-01.3):
 *   Slope 0-5°  → unrestricted for all vehicles
 *   Slope 5-15° → marginal for wheeled, ok for tracked
 *   Slope 15-25°→ tracked only
 *   Slope >25°  → NO-GO for all vehicles
 *
 * Land cover:
 *   Water / wetland → NO-GO
 *   Forest + slope >10° → NO-GO
 *   Forest, urban, slope 5-15° → SLOW-GO
 */
function classify(
  slope: number,
  landCover: string,
): { mobility: MobilityClass; factors: string[] } {
  const factors: string[] = [];

  // Hard NO-GO
  if (landCover === "water") return { mobility: "no-go", factors: ["water body"] };
  if (landCover === "wetland") factors.push("wetland / marsh");
  if (slope > 25) factors.push(`extreme slope ${slope.toFixed(1)}°`);
  if (landCover === "wetland" || slope > 25)
    return { mobility: "no-go", factors };

  // Combined NO-GO
  if (landCover === "forest" && slope > 10) {
    factors.push("forest + moderate slope");
    return { mobility: "no-go", factors };
  }

  // SLOW-GO
  if (slope > 15) factors.push(`steep slope ${slope.toFixed(1)}°`);
  if (landCover === "forest") factors.push("forest cover");
  if (landCover === "urban") factors.push("urban (channelised)");
  if (slope > 5) factors.push(`slope ${slope.toFixed(1)}°`);
  if (slope > 5 || landCover === "forest" || landCover === "urban")
    return { mobility: "slow-go", factors };

  // GO
  return { mobility: "go", factors: ["open terrain, gentle slope"] };
}

// ── Route ──────────────────────────────────────────────────────────

export function registerMcooRoutes(app: Hono) {
  app.get("/api/mcoo", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json(
        { error: "bbox query param required (minLon,minLat,maxLon,maxLat)" },
        400,
      );
    }

    // Adaptive resolution: keep grid under ~1 500 cells.
    const [minLon, minLat, maxLon, maxLat] = bbox;
    const latSpan = maxLat - minLat;
    const lonSpan = maxLon - minLon;
    const resolution =
      Number(c.req.query("resolution")) ||
      Math.max(0.02, Math.sqrt((latSpan * lonSpan) / 1500));

    const cacheKey = TtlCache.key("mcoo", c.req.query("bbox"), resolution.toFixed(5));
    const cached = cache.get<McooAnalysis>(cacheKey);
    if (cached) {
      sourceTracker.mark("mcoo-analysis", "available", `cached · ${cached.totalCells} cells`);
      return c.json(cached);
    }

    // Build grid points.
    const rows = Math.ceil(latSpan / resolution);
    const cols = Math.ceil(lonSpan / resolution);
    const points: { lat: number; lon: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let cc = 0; cc < cols; cc++) {
        points.push({
          lat: minLat + (r + 0.5) * resolution,
          lon: minLon + (cc + 0.5) * resolution,
        });
      }
    }

    try {
      // Fetch elevation and land cover in parallel.
      const [rawElevations, landFeatures] = await Promise.all([
        fetchElevations(points),
        fetchLandCover(bbox).catch(() => [] as LandFeature[]),
      ]);

      // Build 2-D elevation grid for slope computation (null → 0 for sea).
      const elevGrid: number[][] = [];
      for (let r = 0; r < rows; r++) {
        elevGrid[r] = [];
        for (let cc = 0; cc < cols; cc++) {
          elevGrid[r][cc] = rawElevations[r * cols + cc] ?? 0;
        }
      }

      // Approximate cell size in metres.
      const latMid = (minLat + maxLat) / 2;
      const cellLatM = resolution * 110_574;
      const cellLonM =
        resolution * 111_320 * Math.cos((latMid * Math.PI) / 180);

      const half = resolution / 2;
      const grid: McooCell[] = [];
      let totalElev = 0;
      let maxSlope = 0;
      let goCount = 0;
      let slowCount = 0;
      let noCount = 0;

      for (let r = 0; r < rows; r++) {
        for (let cc = 0; cc < cols; cc++) {
          const p = points[r * cols + cc];
          const elev = elevGrid[r][cc];
          totalElev += elev;

          // Central-difference slope.
          const left = cc > 0 ? elevGrid[r][cc - 1] : elev;
          const right = cc < cols - 1 ? elevGrid[r][cc + 1] : elev;
          const up = r > 0 ? elevGrid[r - 1][cc] : elev;
          const down = r < rows - 1 ? elevGrid[r + 1][cc] : elev;
          const dx =
            (right - left) /
            (cc > 0 && cc < cols - 1 ? 2 * cellLonM : cellLonM);
          const dy =
            (down - up) /
            (r > 0 && r < rows - 1 ? 2 * cellLatM : cellLatM);
          const slope =
            Math.atan(Math.sqrt(dx * dx + dy * dy)) * (180 / Math.PI);
          if (slope > maxSlope) maxSlope = slope;

          let lc = cellLandCover(p.lat, p.lon, half, landFeatures);
          // Sea/ocean heuristic: OpenTopoData returns null for ocean;
          // Open-Meteo returns 0 for sea (land in Finland is always > 0 m).
          const rawElev = rawElevations[r * cols + cc];
          if ((rawElev === null || rawElev <= 0) && lc === "open")
            lc = "water";
          const { mobility, factors } = classify(slope, lc);
          if (mobility === "go") goCount++;
          else if (mobility === "slow-go") slowCount++;
          else noCount++;

          grid.push({
            center: [p.lon, p.lat],
            bounds: [p.lon - half, p.lat - half, p.lon + half, p.lat + half],
            classification: mobility,
            slope: Math.round(slope * 10) / 10,
            elevation: Math.round(elev),
            landCover: lc,
            factors,
          });
        }
      }

      const total = grid.length;
      sourceTracker.mark(
        "mcoo-analysis",
        "available",
        `${total} cells · GO ${goCount} / SLOW ${slowCount} / NO-GO ${noCount}`,
      );

      const analysis: McooAnalysis = {
        grid,
        resolution: Math.round(resolution * 1000) / 1000,
        totalCells: total,
        goCount,
        slowGoCount: slowCount,
        noGoCount: noCount,
        avgElevation: Math.round(totalElev / total),
        maxSlope: Math.round(maxSlope * 10) / 10,
        source: "open-meteo-elevation+osm",
        retrievedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, analysis, TTL.TERRAIN);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("mcoo-analysis", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
