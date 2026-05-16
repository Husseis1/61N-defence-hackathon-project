import type { Hono } from "hono";
import { sourceTracker } from "../lib/sourceTracker.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

const OPEN_METEO_ELEVATION = "https://api.open-meteo.com/v1/elevation";
const OPEN_ELEVATION_URL = "https://api.open-elevation.com/api/v1/lookup";

// ── Elevation helpers (same pipeline as MCOO) ─────────────────────

async function fetchElevationsOpenMeteo(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  const results: number[] = [];
  const BATCH = 100;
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
    if (!res || !res.ok) throw new Error(`Open-Meteo Elevation HTTP ${res?.status ?? "unknown"}`);
    const data = (await res.json()) as { elevation: number[] };
    results.push(...data.elevation);
    if (i + BATCH < points.length) await new Promise((r) => setTimeout(r, 200));
  }
  return results;
}

async function fetchElevationsOpenElevation(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  const results: number[] = [];
  const BATCH = 200;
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
    if (i + BATCH < points.length) await new Promise((r) => setTimeout(r, 100));
  }
  return results;
}

async function fetchElevations(
  points: { lat: number; lon: number }[],
): Promise<number[]> {
  try {
    return await fetchElevationsOpenMeteo(points);
  } catch {
    return await fetchElevationsOpenElevation(points);
  }
}

// ── Viewshed computation ──────────────────────────────────────────

interface ViewshedCell {
  lat: number;
  lon: number;
  elevation: number;
  visible: boolean;
}

interface ViewshedResult {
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

/** Approximate metres per degree at a given latitude. */
function metresPerDegree(lat: number): { latM: number; lonM: number } {
  const latRad = (lat * Math.PI) / 180;
  return { latM: 111_132, lonM: 111_132 * Math.cos(latRad) };
}

/**
 * Line-of-sight check using Bresenham-like ray walk over the elevation grid.
 * Returns true if the target cell is visible from the observer.
 */
function isVisible(
  obsRow: number,
  obsCol: number,
  obsElev: number, // observer ground elevation + height offset
  tgtRow: number,
  tgtCol: number,
  elevGrid: number[][],
  cellSizeM: number, // approximate cell size in metres
): boolean {
  const dr = tgtRow - obsRow;
  const dc = tgtCol - obsCol;
  const steps = Math.max(Math.abs(dr), Math.abs(dc));
  if (steps === 0) return true;

  const distM = Math.sqrt(dr * dr + dc * dc) * cellSizeM;

  let maxTan = -Infinity;
  for (let s = 1; s <= steps; s++) {
    const r = obsRow + Math.round((dr * s) / steps);
    const c = obsCol + Math.round((dc * s) / steps);
    if (r < 0 || r >= elevGrid.length || c < 0 || c >= elevGrid[0].length) return false;

    const cellElev = elevGrid[r][c];
    const stepDistM = Math.sqrt(
      ((r - obsRow) * cellSizeM) ** 2 + ((c - obsCol) * cellSizeM) ** 2,
    );
    if (stepDistM === 0) continue;

    // Earth curvature correction: drop ≈ d²/(2R), R=6371000
    const curvatureDrop = (stepDistM * stepDistM) / (2 * 6_371_000);
    const effectiveElev = cellElev - curvatureDrop;

    const tanAngle = (effectiveElev - obsElev) / stepDistM;
    if (s < steps && tanAngle >= maxTan) {
      maxTan = tanAngle;
    }
    // For the target cell, check if it's above all intermediate horizon angles
    if (s === steps) {
      return tanAngle >= maxTan;
    }
  }
  return true;
}

export function registerViewshedRoutes(app: Hono) {
  app.get("/api/viewshed", async (c) => {
    const lat = parseFloat(c.req.query("lat") ?? "");
    const lon = parseFloat(c.req.query("lon") ?? "");
    const height = parseFloat(c.req.query("height") ?? "2"); // observer height in metres
    const radius = Math.min(parseFloat(c.req.query("radius") ?? "5000"), 10_000); // metres, max 10km

    if (isNaN(lat) || isNaN(lon)) {
      return c.json({ error: "lat and lon query params required" }, 400);
    }

    const cacheKey = TtlCache.key("viewshed", lat.toFixed(4), lon.toFixed(4), radius.toString());
    const cached = cache.get<ViewshedResult>(cacheKey);
    if (cached) {
      sourceTracker.mark("viewshed", "available", "cached");
      return c.json(cached);
    }

    try {
      const { latM, lonM } = metresPerDegree(lat);

      // Grid resolution: target ~150m cells for reasonable speed
      const cellSizeM = Math.max(100, Math.min(200, radius / 25));
      const cellsPerSide = Math.ceil((radius * 2) / cellSizeM);
      const half = Math.floor(cellsPerSide / 2);

      const dLat = cellSizeM / latM;
      const dLon = cellSizeM / lonM;

      // Build grid points
      const points: { lat: number; lon: number; row: number; col: number }[] = [];
      for (let r = 0; r < cellsPerSide; r++) {
        for (let col = 0; col < cellsPerSide; col++) {
          const pLat = lat + (r - half) * dLat;
          const pLon = lon + (col - half) * dLon;
          // Only include points within radius (circular, not square)
          const distLat = (r - half) * cellSizeM;
          const distLon = (col - half) * cellSizeM;
          if (distLat * distLat + distLon * distLon <= radius * radius) {
            points.push({ lat: pLat, lon: pLon, row: r, col });
          }
        }
      }

      // Fetch elevations
      const elevations = await fetchElevations(
        points.map((p) => ({ lat: p.lat, lon: p.lon })),
      );

      // Build 2D elevation grid (fill missing with 0)
      const elevGrid: number[][] = Array.from({ length: cellsPerSide }, () =>
        new Array(cellsPerSide).fill(0),
      );
      for (let i = 0; i < points.length; i++) {
        elevGrid[points[i].row][points[i].col] = elevations[i] ?? 0;
      }

      const obsElev = (elevGrid[half]?.[half] ?? 0) + height;

      // Compute viewshed
      const cells: ViewshedCell[] = [];
      let visibleCount = 0;
      let maxRange = 0;

      for (const pt of points) {
        const visible = isVisible(
          half, half, obsElev, pt.row, pt.col, elevGrid, cellSizeM,
        );
        cells.push({
          lat: pt.lat,
          lon: pt.lon,
          elevation: elevGrid[pt.row][pt.col],
          visible,
        });
        if (visible) {
          visibleCount++;
          const d = Math.sqrt(
            ((pt.row - half) * cellSizeM) ** 2 +
            ((pt.col - half) * cellSizeM) ** 2,
          );
          if (d > maxRange) maxRange = d;
        }
      }

      const result: ViewshedResult = {
        observer: {
          lat,
          lon,
          elevation: elevGrid[half]?.[half] ?? 0,
          height,
        },
        cells,
        visibleCount,
        totalCount: cells.length,
        visiblePct: Math.round((visibleCount / cells.length) * 100),
        maxRange: Math.round(maxRange),
        gridResolution: Math.round(cellSizeM),
        source: "Open-Meteo Elevation / Open Elevation",
        retrievedAt: new Date().toISOString(),
      };

      cache.set(cacheKey, result, TTL.WEATHER); // 30 min cache
      sourceTracker.mark("viewshed", "available", `${cells.length} cells, ${result.visiblePct}% visible`);
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("viewshed", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
