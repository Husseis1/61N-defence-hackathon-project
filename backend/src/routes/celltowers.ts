import type { Hono } from "hono";
import type { BBox, CellTower, CellTowerAnalysis, RadioType } from "@ipb/shared";
import { gunzipSync } from "node:zlib";
import { readFileSync, writeFileSync, statSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

function getOpenCellKey(): string {
  return process.env.API_KEY_OPENCELL ?? "";
}

/** Finnish operator names by MNC (MCC 244). */
const FINNISH_OPERATORS: Record<number, string> = {
  1: "Elisa",
  3: "DNA",
  5: "Telia",
  7: "Nokia (test)",
  9: "Finnet",
  10: "TDC",
  12: "DNA",
  14: "Ålands Mobiltelefon",
  21: "Elisa",
  29: "Scnl Truphone",
  91: "Telia",
};

/** Typical coverage radius by radio type (metres) when API returns 0 or very small range. */
const DEFAULT_RANGE: Record<RadioType, number> = {
  GSM: 5000,
  UMTS: 3000,
  LTE: 2000,
  NR: 1000,
  NBIOT: 5000,
  CDMA: 4000,
};

function resolveOperator(mcc: number, mnc: number): string | undefined {
  if (mcc === 244) return FINNISH_OPERATORS[mnc];
  return undefined;
}

// ---------------------------------------------------------------------------
// Bulk Finland tower cache (MCC 244)
// ---------------------------------------------------------------------------

/** Generous Finland bounding box. */
const FINLAND_BBOX: BBox = [19.0, 59.5, 31.7, 70.1];

/** In-memory cache of every Finnish cell tower. */
let finlandTowers: CellTower[] | null = null;
/** Promise guard so concurrent requests don't trigger parallel downloads. */
let finlandFetchPromise: Promise<CellTower[]> | null = null;

function bboxInsideFinland(bbox: BBox): boolean {
  return (
    bbox[0] >= FINLAND_BBOX[0] &&
    bbox[1] >= FINLAND_BBOX[1] &&
    bbox[2] <= FINLAND_BBOX[2] &&
    bbox[3] <= FINLAND_BBOX[3]
  );
}

// Cache dir: backend/.cache (resolve relative to this source file)
const __dirname = fileURLToPath(new URL(".", import.meta.url));
const CACHE_DIR = join(__dirname, "..", "..", ".cache");
const CACHE_FILE = join(CACHE_DIR, "opencellid_244.csv.gz");
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
console.log(`[celltowers] Cache path: ${CACHE_FILE}`);

/** Check if the cached file exists and is fresh (< 30 days old). */
function cachedFileIsFresh(): boolean {
  try {
    const st = statSync(CACHE_FILE);
    return Date.now() - st.mtimeMs < MAX_AGE_MS;
  } catch {
    return false;
  }
}

/**
 * Load the full MCC 244 (Finland) dataset.
 * Uses a local .cache file to avoid re-downloading on every server restart.
 * Re-downloads if the file is missing or older than 30 days.
 */
async function loadFinlandTowers(): Promise<CellTower[]> {
  if (finlandTowers) return finlandTowers;
  if (finlandFetchPromise) return finlandFetchPromise;

  finlandFetchPromise = (async () => {
    let compressed: Buffer;

    if (cachedFileIsFresh()) {
      console.log("[celltowers] Loading Finland towers from cached file …");
      compressed = readFileSync(CACHE_FILE);
    } else {
      const key = getOpenCellKey();
      if (!key) throw new Error("API_KEY_OPENCELL not configured");

      console.log("[celltowers] Downloading Finland bulk dataset (MCC 244) …");
      const url = `https://opencellid.org/ocid/downloads?token=${encodeURIComponent(key)}&type=mcc&file=244.csv.gz`;
      const res = await fetch(url, {
        headers: { "User-Agent": "ipb-automation/0.1 (61N hackathon)" },
        signal: AbortSignal.timeout(120_000),
      });

      if (!res.ok) {
        throw new Error(`Bulk download failed: HTTP ${res.status} ${res.statusText}`);
      }

      const ct = res.headers.get("content-type") ?? "";
      compressed = Buffer.from(await res.arrayBuffer());

      const isGzip = compressed.length >= 2 && compressed[0] === 0x1f && compressed[1] === 0x8b;
      if (!isGzip) {
        const body = compressed.toString("utf-8").slice(0, 500);
        throw new Error(`OpenCellID returned non-gzip response (content-type: ${ct}, length: ${compressed.length}): ${body}`);
      }

      // Persist to disk for future runs
      try {
        mkdirSync(CACHE_DIR, { recursive: true });
        writeFileSync(CACHE_FILE, compressed);
        console.log(`[celltowers] Cached download to ${CACHE_FILE}`);
      } catch (err) {
        console.warn("[celltowers] Failed to write cache file:", err instanceof Error ? err.message : err);
      }
    }

    let csv: string;
    try {
      csv = gunzipSync(compressed).toString("utf-8");
    } catch (err) {
      throw new Error(`Failed to decompress OpenCellID data (length: ${compressed.length}): ${err instanceof Error ? err.message : String(err)}`);
    }

    // CSV columns: radio,mcc,net,area,cell,unit,lon,lat,range,samples,changeable,created,updated,averageSignal
    const lines = csv.split("\n");
    const towers: CellTower[] = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line || line.length < 10) continue;
      const c = line.split(",");
      if (c.length < 14) continue;

      const radio = c[0] as RadioType;
      const mcc = parseInt(c[1], 10);
      const mnc = parseInt(c[2], 10);
      const lac = parseInt(c[3], 10);
      const cellId = parseInt(c[4], 10);
      const lon = parseFloat(c[6]);
      const lat = parseFloat(c[7]);
      const rawRange = parseInt(c[8], 10);
      const samples = parseInt(c[9], 10);
      const avgSignal = parseInt(c[13], 10);

      if (Number.isNaN(lat) || Number.isNaN(lon)) continue;

      const range = rawRange > 50 ? rawRange : DEFAULT_RANGE[radio] ?? 3000;

      towers.push({
        lat,
        lon,
        radio,
        range,
        mcc,
        mnc,
        lac,
        cellId,
        samples,
        averageSignalStrength: !Number.isNaN(avgSignal) && avgSignal !== 0 ? avgSignal : undefined,
        operator: resolveOperator(mcc, mnc),
      });
    }

    console.log(`[celltowers] Loaded ${towers.length} Finnish towers into memory`);
    finlandTowers = towers;
    return towers;
  })();

  try {
    return await finlandFetchPromise;
  } catch (err) {
    // Allow retry on next request
    finlandFetchPromise = null;
    throw err;
  }
}

function filterByBbox(towers: CellTower[], bbox: BBox): CellTower[] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return towers.filter(
    (t) => t.lon >= minLon && t.lon <= maxLon && t.lat >= minLat && t.lat <= maxLat,
  );
}

export function registerCellTowerRoutes(app: Hono) {
  app.get("/api/celltowers", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    if (!getOpenCellKey()) {
      sourceTracker.mark("opencellid", "unavailable", "API_KEY_OPENCELL not configured");
      return c.json({ error: "OpenCellID API key not configured" }, 503);
    }

    try {
      // Per-bbox analysis cache (avoids re-filtering + re-computing breakdown)
      const cacheKey = TtlCache.key("celltowers", c.req.query("bbox"));
      const cached = cache.get<CellTowerAnalysis>(cacheKey);
      if (cached) {
        sourceTracker.mark("opencellid", "available", `cached · ${cached.totalCount} towers`);
        return c.json(cached);
      }

      // Load all Finland towers once (bulk CSV download), then filter by bbox
      let towers: CellTower[];
      if (bboxInsideFinland(bbox)) {
        const all = await loadFinlandTowers();
        towers = filterByBbox(all, bbox);
      } else {
        // Non-Finland fallback: shouldn't happen for this hackathon, but be safe
        sourceTracker.mark("opencellid", "unavailable", "Only Finland data is supported");
        return c.json({ error: "Only Finland bboxes are supported" }, 400);
      }

      const radioBreakdown: Record<string, number> = {};
      let totalRange = 0;
      for (const t of towers) {
        radioBreakdown[t.radio] = (radioBreakdown[t.radio] ?? 0) + 1;
        totalRange += t.range;
      }

      const analysis: CellTowerAnalysis = {
        towers,
        totalCount: towers.length,
        radioBreakdown,
        avgRangeM: towers.length > 0 ? Math.round(totalRange / towers.length) : 0,
        source: "opencellid",
        retrievedAt: new Date().toISOString(),
      };

      sourceTracker.mark(
        "opencellid",
        towers.length > 0 ? "available" : "partial",
        `${towers.length} towers (${Object.entries(radioBreakdown).map(([k, v]) => `${k}:${v}`).join(", ")})`,
      );

      cache.set(cacheKey, analysis, TTL.TERRAIN);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("opencellid", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
