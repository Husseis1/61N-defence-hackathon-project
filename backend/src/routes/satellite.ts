import type { Hono } from "hono";
import type { SatellitePass, SatellitePosition, SatelliteAnalysis } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox, bboxCenter } from "../lib/bbox.js";

const N2YO_BASE = "https://api.n2yo.com/rest/v1/satellite";

/**
 * Operationally relevant satellites for IPB surveillance analysis.
 * These are publicly known — no classified NORAD IDs.
 *
 * Rate budget: N2YO allows 100 radio-pass + 1000 position calls/hr.
 * We query a curated set to stay well within limits.
 */
const TRACKED_SATELLITES: { id: number; name: string; category: string }[] = [
  // Reconnaissance / imaging
  { id: 25544, name: "ISS (ZARYA)", category: "Space Station" },
  { id: 49260, name: "Sentinel-2B", category: "Earth Resources" },
  { id: 43613, name: "Sentinel-3B", category: "Earth Resources" },
  { id: 33591, name: "NOAA 19", category: "Weather" },
  { id: 29499, name: "MetOp-A", category: "Weather" },
  { id: 44387, name: "COSMOS 2535", category: "Military" },
  { id: 47951, name: "COSMOS 2556", category: "Military" },
  { id: 39634, name: "COSMOS 2499", category: "Military" },
  { id: 40358, name: "COSMOS 2504", category: "Military" },
  { id: 28654, name: "LACROSSE 5", category: "Military" },
];

interface N2YORadioPassResponse {
  info: { satid: number; satname: string; transactionscount: number; passescount: number };
  passes?: {
    startAz: number;
    startAzCompass: string;
    startUTC: number;
    maxAz: number;
    maxAzCompass: string;
    maxEl: number;
    maxUTC: number;
    endAz: number;
    endAzCompass: string;
    endUTC: number;
  }[];
}

interface N2YOPositionsResponse {
  info: { satid: number; satname: string; transactionscount: number };
  positions?: {
    satlatitude: number;
    satlongitude: number;
    sataltitude: number;
    timestamp: number;
  }[];
}

function apiUrl(path: string): string {
  const key = process.env.API_KEY_N2YO;
  return `${N2YO_BASE}${path}&apiKey=${key}`;
}

async function fetchRadioPasses(
  satId: number,
  lat: number,
  lon: number,
  days: number,
  minElevation: number,
): Promise<N2YORadioPassResponse> {
  const url = apiUrl(`/radiopasses/${satId}/${lat}/${lon}/0/${days}/${minElevation}/`);
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
  });
  if (!res.ok) throw new Error(`N2YO radiopasses HTTP ${res.status}`);
  return (await res.json()) as N2YORadioPassResponse;
}

async function fetchPositions(
  satId: number,
  lat: number,
  lon: number,
  seconds: number,
): Promise<N2YOPositionsResponse> {
  const url = apiUrl(`/positions/${satId}/${lat}/${lon}/0/${seconds}/`);
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
  });
  if (!res.ok) throw new Error(`N2YO positions HTTP ${res.status}`);
  return (await res.json()) as N2YOPositionsResponse;
}

function unixToIso(ts: number): string {
  return new Date(ts * 1000).toISOString();
}

export function registerSatelliteRoutes(app: Hono) {
  /**
   * GET /api/satellite/passes?bbox=...&days=3&minEl=10
   *
   * Returns predicted satellite passes over the AO center for the tracked set.
   * Also fetches current ground-track positions (next 300s) for each satellite
   * to display on the map.
   */
  app.get("/api/satellite/passes", async (c) => {
    const apiKey = process.env.API_KEY_N2YO;
    if (!apiKey) {
      sourceTracker.mark("n2yo", "unavailable", "API_KEY_N2YO not configured");
      return c.json({ error: "N2YO API key not configured" }, 503);
    }

    const bbox = parseBbox(c.req.query("bbox"));
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    let center: [number, number] | null = null;
    if (bbox) center = bboxCenter(bbox);
    else if (Number.isFinite(lat) && Number.isFinite(lon)) center = [lon, lat];
    if (!center) {
      return c.json({ error: "bbox or lat/lon required" }, 400);
    }

    const obsLat = center[1];
    const obsLon = center[0];
    const days = Math.max(1, Math.min(10, Number(c.req.query("days") ?? 3)));
    const minEl = Math.max(0, Math.min(90, Number(c.req.query("minEl") ?? 10)));

    const allPasses: SatellitePass[] = [];
    const allPositions: SatellitePosition[] = [];
    let successCount = 0;
    let errorCount = 0;

    // Fetch passes for all tracked satellites sequentially to respect rate limits.
    // Use a small delay between calls to avoid burst throttling.
    for (const sat of TRACKED_SATELLITES) {
      try {
        const passData = await fetchRadioPasses(sat.id, obsLat, obsLon, days, minEl);
        if (passData.passes) {
          for (const p of passData.passes) {
            allPasses.push({
              satId: sat.id,
              satName: passData.info.satname || sat.name,
              startUTC: unixToIso(p.startUTC),
              maxUTC: unixToIso(p.maxUTC),
              endUTC: unixToIso(p.endUTC),
              maxElevation: p.maxEl,
              startAzimuth: p.startAz,
              startAzCompass: p.startAzCompass,
              maxAzimuth: p.maxAz,
              maxAzCompass: p.maxAzCompass,
              endAzimuth: p.endAz,
              endAzCompass: p.endAzCompass,
              duration: p.endUTC - p.startUTC,
              category: sat.category,
            });
          }
        }
        successCount++;
      } catch (err) {
        console.warn(`[satellite] radiopasses failed for ${sat.name}:`, err);
        errorCount++;
      }

      // Fetch current ground-track (300s = 5 minutes ahead).
      try {
        const posData = await fetchPositions(sat.id, obsLat, obsLon, 300);
        if (posData.positions) {
          for (const pos of posData.positions) {
            allPositions.push({
              satId: sat.id,
              satName: posData.info.satname || sat.name,
              lat: pos.satlatitude,
              lon: pos.satlongitude,
              alt: pos.sataltitude,
              timestamp: unixToIso(pos.timestamp),
            });
          }
        }
      } catch {
        // Position fetch is best-effort for map display.
      }

      // Small delay between satellites to avoid bursty rate-limit hits.
      await new Promise((r) => setTimeout(r, 200));
    }

    // Sort passes chronologically.
    allPasses.sort((a, b) => a.startUTC.localeCompare(b.startUTC));

    const statusMsg = `${allPasses.length} passes from ${successCount} sats (${errorCount} errors)`;
    sourceTracker.mark(
      "n2yo",
      errorCount === 0 ? "available" : successCount > 0 ? "partial" : "unavailable",
      statusMsg,
    );

    const result: SatelliteAnalysis = {
      passes: allPasses,
      positions: allPositions,
      observerLat: obsLat,
      observerLon: obsLon,
      retrievedAt: new Date().toISOString(),
    };
    return c.json(result);
  });

  /**
   * GET /api/satellite/above?lat=...&lon=...&radius=70&category=0
   *
   * Returns all satellites currently above the observer within search radius.
   * Useful for "what's overhead right now?" display.
   */
  app.get("/api/satellite/above", async (c) => {
    const apiKey = process.env.API_KEY_N2YO;
    if (!apiKey) {
      sourceTracker.mark("n2yo", "unavailable", "API_KEY_N2YO not configured");
      return c.json({ error: "N2YO API key not configured" }, 503);
    }

    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return c.json({ error: "lat/lon required" }, 400);
    }
    const radius = Math.max(0, Math.min(90, Number(c.req.query("radius") ?? 70)));
    const category = Number(c.req.query("category") ?? 0);

    try {
      const url = apiUrl(`/above/${lat}/${lon}/0/${radius}/${category}/`);
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
      });
      if (!res.ok) throw new Error(`N2YO above HTTP ${res.status}`);
      const data = await res.json();
      sourceTracker.mark("n2yo", "available", `${data.info?.satcount ?? 0} sats above`);
      return c.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("n2yo", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
