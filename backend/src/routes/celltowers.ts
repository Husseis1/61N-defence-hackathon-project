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

// ---------------------------------------------------------------------------
// Country / MCC configuration
// ---------------------------------------------------------------------------

interface MccConfig {
  mcc: number;
  country: string;
  bbox: BBox;
  operators: Record<number, string>;
}

const MCC_CONFIGS: MccConfig[] = [
  {
    mcc: 244,
    country: "Finland",
    bbox: [19.0, 59.5, 31.7, 70.1],
    operators: {
      1: "Elisa", 3: "DNA", 5: "Telia", 7: "Nokia (test)", 9: "Finnet",
      10: "TDC", 12: "DNA", 14: "Ålands Mobiltelefon", 21: "Elisa", 29: "Scnl Truphone", 91: "Telia",
    },
  },
  {
    mcc: 248,
    country: "Estonia",
    bbox: [21.5, 57.5, 28.2, 59.7],
    operators: { 1: "Telia", 2: "Elisa", 3: "Tele2" },
  },
  {
    mcc: 240,
    country: "Sweden",
    bbox: [11.0, 55.3, 24.2, 69.1],
    operators: { 1: "Telia", 2: "3/Hi3G", 7: "Tele2", 8: "Telenor" },
  },
  {
    mcc: 250,
    country: "Russia",
    bbox: [27.0, 41.0, 45.0, 82.0],
    operators: { 1: "MTS", 2: "MegaFon", 20: "T2/Tele2", 99: "Beeline" },
  },
  {
    mcc: 250,
    country: "Russia (Kaliningrad)",
    bbox: [19.0, 54.0, 23.5, 55.5],
    operators: { 1: "MTS", 2: "MegaFon", 20: "T2/Tele2", 99: "Beeline" },
  },
  {
    mcc: 255,
    country: "Ukraine",
    bbox: [22.0, 44.3, 40.3, 52.4],
    operators: {
      1: "Vodafone UA", 3: "Kyivstar", 5: "Vodafone UA", 6: "lifecell",
      7: "lifecell", 23: "3mob", 50: "Vodafone UA", 67: "Kyivstar", 68: "Kyivstar",
    },
  },
];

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
  const cfg = MCC_CONFIGS.find((c) => c.mcc === mcc);
  return cfg?.operators[mnc];
}

// ---------------------------------------------------------------------------
// Per-MCC bulk tower cache
// ---------------------------------------------------------------------------

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const CACHE_DIR = join(__dirname, "..", "..", ".cache");
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
console.log(`[celltowers] Cache dir: ${CACHE_DIR}`);

/** In-memory cache of towers per MCC. */
const towersByMcc = new Map<number, CellTower[]>();
/** Promise guard per MCC so concurrent requests don't trigger parallel downloads. */
const fetchPromises = new Map<number, Promise<CellTower[]>>();

function cacheFilePath(mcc: number): string {
  return join(CACHE_DIR, `opencellid_${mcc}.csv.gz`);
}

function cachedFileIsFresh(mcc: number): boolean {
  try {
    const st = statSync(cacheFilePath(mcc));
    return Date.now() - st.mtimeMs < MAX_AGE_MS;
  } catch {
    return false;
  }
}

function parseCsvToTowers(csv: string): CellTower[] {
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
      lat, lon, radio, range, mcc, mnc, lac, cellId, samples,
      averageSignalStrength: !Number.isNaN(avgSignal) && avgSignal !== 0 ? avgSignal : undefined,
      operator: resolveOperator(mcc, mnc),
    });
  }
  return towers;
}

async function loadTowersForMcc(mcc: number): Promise<CellTower[]> {
  const existing = towersByMcc.get(mcc);
  if (existing) return existing;

  const running = fetchPromises.get(mcc);
  if (running) return running;

  const promise = (async () => {
    let compressed: Buffer;
    const filePath = cacheFilePath(mcc);

    if (cachedFileIsFresh(mcc)) {
      console.log(`[celltowers] Loading MCC ${mcc} from cached file …`);
      compressed = readFileSync(filePath);
    } else {
      const key = getOpenCellKey();
      if (!key) throw new Error("API_KEY_OPENCELL not configured");

      console.log(`[celltowers] Downloading bulk dataset (MCC ${mcc}) …`);
      const url = `https://opencellid.org/ocid/downloads?token=${encodeURIComponent(key)}&type=mcc&file=${mcc}.csv.gz`;
      const res = await fetch(url, {
        headers: { "User-Agent": "ipb-automation/0.1 (61N hackathon)" },
        signal: AbortSignal.timeout(120_000),
      });

      if (!res.ok) {
        throw new Error(`Bulk download failed for MCC ${mcc}: HTTP ${res.status} ${res.statusText}`);
      }

      compressed = Buffer.from(await res.arrayBuffer());

      const isGzip = compressed.length >= 2 && compressed[0] === 0x1f && compressed[1] === 0x8b;
      if (!isGzip) {
        const body = compressed.toString("utf-8").slice(0, 500);
        throw new Error(`OpenCellID returned non-gzip for MCC ${mcc} (length: ${compressed.length}): ${body}`);
      }

      try {
        mkdirSync(CACHE_DIR, { recursive: true });
        writeFileSync(filePath, compressed);
        console.log(`[celltowers] Cached MCC ${mcc} to ${filePath}`);
      } catch (err) {
        console.warn("[celltowers] Failed to write cache file:", err instanceof Error ? err.message : err);
      }
    }

    let csv: string;
    try {
      csv = gunzipSync(compressed).toString("utf-8");
    } catch (err) {
      throw new Error(`Failed to decompress MCC ${mcc} data: ${err instanceof Error ? err.message : String(err)}`);
    }

    const towers = parseCsvToTowers(csv);
    console.log(`[celltowers] Loaded ${towers.length} towers for MCC ${mcc}`);
    towersByMcc.set(mcc, towers);
    return towers;
  })();

  fetchPromises.set(mcc, promise);
  try {
    return await promise;
  } catch (err) {
    fetchPromises.delete(mcc);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function bboxesOverlap(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function getMccsForBbox(bbox: BBox): MccConfig[] {
  return MCC_CONFIGS.filter((cfg) => bboxesOverlap(bbox, cfg.bbox));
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
      const cacheKey = TtlCache.key("celltowers", c.req.query("bbox"));
      const cached = cache.get<CellTowerAnalysis>(cacheKey);
      if (cached) {
        sourceTracker.mark("opencellid", "available", `cached · ${cached.totalCount} towers`);
        return c.json(cached);
      }

      // Find which MCCs overlap the query bbox
      const mccs = getMccsForBbox(bbox);
      if (mccs.length === 0) {
        sourceTracker.mark("opencellid", "partial", "No supported country for this bbox");
        const empty: CellTowerAnalysis = {
          towers: [], totalCount: 0, radioBreakdown: {}, avgRangeM: 0,
          source: "opencellid (no coverage)", retrievedAt: new Date().toISOString(),
        };
        return c.json(empty);
      }

      // Load towers from all matching MCCs in parallel
      const allTowers: CellTower[] = [];
      const loadResults = await Promise.allSettled(mccs.map((cfg) => loadTowersForMcc(cfg.mcc)));
      for (const result of loadResults) {
        if (result.status === "fulfilled") {
          allTowers.push(...filterByBbox(result.value, bbox));
        }
      }

      const radioBreakdown: Record<string, number> = {};
      let totalRange = 0;
      for (const t of allTowers) {
        radioBreakdown[t.radio] = (radioBreakdown[t.radio] ?? 0) + 1;
        totalRange += t.range;
      }

      // Cap towers sent to the frontend to keep JSON payload reasonable.
      // Prefer LTE/NR towers over GSM for display; keep all for statistics.
      const MAX_TOWERS = 5000;
      let displayTowers = allTowers;
      if (allTowers.length > MAX_TOWERS) {
        // Priority: NR > LTE > UMTS > GSM > others
        const priority: Record<string, number> = { NR: 0, LTE: 1, UMTS: 2, GSM: 3 };
        displayTowers = [...allTowers]
          .sort((a, b) => (priority[a.radio] ?? 4) - (priority[b.radio] ?? 4))
          .slice(0, MAX_TOWERS);
      }

      const analysis: CellTowerAnalysis = {
        towers: displayTowers,
        totalCount: allTowers.length,
        radioBreakdown,
        avgRangeM: allTowers.length > 0 ? Math.round(totalRange / allTowers.length) : 0,
        source: `opencellid (MCC: ${mccs.map((c) => c.mcc).join(", ")})`,
        retrievedAt: new Date().toISOString(),
      };

      sourceTracker.mark(
        "opencellid",
        allTowers.length > 0 ? "available" : "partial",
        `${allTowers.length} towers (${Object.entries(radioBreakdown).map(([k, v]) => `${k}:${v}`).join(", ")})`,
      );

      cache.set(cacheKey, analysis, TTL.CELLTOWERS);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("opencellid", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
