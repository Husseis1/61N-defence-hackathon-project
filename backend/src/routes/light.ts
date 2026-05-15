import type { Hono } from "hono";
import type { LightTableEntry } from "@ipb/shared";
import SunCalc from "suncalc";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox, bboxCenter } from "../lib/bbox.js";

function fmt(d: Date | undefined): string {
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : "";
}

function buildLightTable(lat: number, lon: number, days: number): LightTableEntry[] {
  const out: LightTableEntry[] = [];
  const today = new Date();
  today.setUTCHours(12, 0, 0, 0);
  for (let i = 0; i < days; i++) {
    const date = new Date(today.getTime() + i * 86400000);
    const times = SunCalc.getTimes(date, lat, lon);
    const moon = SunCalc.getMoonIllumination(date);
    out.push({
      date: date.toISOString().slice(0, 10),
      sunrise: fmt(times.sunrise),
      sunset: fmt(times.sunset),
      beginCivilTwilight: fmt(times.dawn),
      endCivilTwilight: fmt(times.dusk),
      moonPhase: moon.phase,
      moonIllumination: moon.fraction,
    });
  }
  return out;
}

export function registerLightRoutes(app: Hono) {
  app.get("/api/light", (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    const days = Math.max(1, Math.min(14, Number(c.req.query("days") ?? 5)));
    let center: [number, number] | null = null;
    if (bbox) center = bboxCenter(bbox);
    else if (Number.isFinite(lat) && Number.isFinite(lon)) center = [lon, lat];
    if (!center) {
      return c.json({ error: "bbox or lat/lon required" }, 400);
    }
    const table = buildLightTable(center[1], center[0], days);
    sourceTracker.mark("suncalc", "available", `${table.length} day light table`);
    return c.json({ table, location: { lat: center[1], lon: center[0] } });
  });
}
