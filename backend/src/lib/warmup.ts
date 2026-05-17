/**
 * Background cache warmer.
 * On startup, pre-fetches data for every REGION_PRESET so the frontend
 * always gets instant responses.  Only hits external APIs for regions
 * not already cached on disk.  Runs with staggered concurrency to avoid
 * overloading Overpass / other APIs.
 */
import { REGION_PRESETS } from "@ipb/shared";
import type { BBox } from "@ipb/shared";
import { cache, TTL, TtlCache } from "./cache.js";

// Internal fetch against our own Hono server (runs after listen())
const SELF_BASE = `http://localhost:${process.env.PORT ?? 3001}`;

async function selfGet(path: string): Promise<boolean> {
  try {
    const res = await fetch(`${SELF_BASE}${path}`, {
      signal: AbortSignal.timeout(180_000), // generous — Overpass can be slow
    });
    return res.ok;
  } catch (err) {
    console.warn(`[warmup] FAIL ${path}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

function bboxStr(bbox: BBox): string {
  return bbox.join(",");
}

/**
 * Warm the cache for all region presets.
 * Fetches each layer sequentially per region to avoid Overpass rate limits.
 * Skips layers that are already cached.
 */
export async function warmupCache(): Promise<void> {
  const regions = Object.values(REGION_PRESETS);
  console.log(`[warmup] Pre-fetching data for ${regions.length} regions…`);

  let cached = 0;
  let fetched = 0;
  let failed = 0;

  for (const region of regions) {
    const bb = bboxStr(region.bbox);

    // OSM layers — the heavy Overpass ones
    for (const layer of ["infrastructure", "roads", "bridges", "tunnels", "landuse", "waterways"] as const) {
      const cacheKey = TtlCache.key("osm", layer, bb);
      if (cache.get(cacheKey) !== undefined) { cached++; continue; }
      const ok = await selfGet(`/api/osm/${layer}?bbox=${bb}`);
      if (ok) fetched++; else failed++;
    }

    // Digiroad (road network analysis)
    {
      const cacheKey = TtlCache.key("digiroad", bb);
      if (cache.get(cacheKey) !== undefined) { cached++; } else {
        const ok = await selfGet(`/api/digiroad?bbox=${bb}`);
        if (ok) fetched++; else failed++;
      }
    }

    // Chokepoints
    {
      const cacheKey = TtlCache.key("chokepoints", bb);
      if (cache.get(cacheKey) !== undefined) { cached++; } else {
        const ok = await selfGet(`/api/chokepoints?bbox=${bb}`);
        if (ok) fetched++; else failed++;
      }
    }

    // Weather (short TTL so always re-fetch, but still caches for 30 min)
    {
      const center = region.center;
      const cacheKey = TtlCache.key("weather", center[0].toFixed(3), center[1].toFixed(3));
      if (cache.get(cacheKey) !== undefined) { cached++; } else {
        const ok = await selfGet(`/api/weather?bbox=${bb}`);
        if (ok) fetched++; else failed++;
      }
    }

    // Light conditions
    {
      const ok = await selfGet(`/api/light?bbox=${bb}&days=5`);
      if (ok) fetched++; else failed++;
    }

    // Population
    {
      const cacheKey = TtlCache.key("pop", bb);
      if (cache.get(cacheKey) !== undefined) { cached++; } else {
        const ok = await selfGet(`/api/population?bbox=${bb}`);
        if (ok) fetched++; else failed++;
      }
    }

    // Cell towers
    {
      const cacheKey = TtlCache.key("celltowers", bb);
      if (cache.get(cacheKey) !== undefined) { cached++; } else {
        const ok = await selfGet(`/api/celltowers?bbox=${bb}`);
        if (ok) fetched++; else failed++;
      }
    }

    console.log(`[warmup] ${region.name} (${region.country}) done`);
  }

  console.log(`[warmup] Complete: ${cached} cached, ${fetched} fetched, ${failed} failed`);
}
