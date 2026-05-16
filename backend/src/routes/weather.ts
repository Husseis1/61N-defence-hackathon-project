import type { Hono } from "hono";
import type { WeatherAnalysis, WeatherForecastPoint, WeatherImpactFlag } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox, bboxCenter } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";
import { fetchFmiForecast } from "../lib/fmi.js";

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";

/** Check if coordinates fall within Finland. */
function isFinlandCoords(lon: number, lat: number): boolean {
  return lat >= 59 && lat <= 71 && lon >= 19 && lon <= 32;
}

/**
 * Operational thresholds derived from IPB doctrine + commonly cited drone/aviation limits.
 * Values are deliberately conservative; the UI flags severity so the planner can override.
 */
function evaluateImpacts(forecast: WeatherForecastPoint[]): WeatherImpactFlag[] {
  const flags: WeatherImpactFlag[] = [];
  for (const f of forecast) {
    // Wind thresholds (small drone < 8 m/s, medium drone < 15 m/s)
    if (f.windSpeedMs >= 15) {
      flags.push({
        time: f.time,
        factor: "wind",
        value: f.windSpeedMs,
        unit: "m/s",
        severity: "critical",
        impact: "All consumer/tactical drone classes grounded; aviation degraded",
      });
    } else if (f.windSpeedMs >= 8) {
      flags.push({
        time: f.time,
        factor: "wind",
        value: f.windSpeedMs,
        unit: "m/s",
        severity: "high",
        impact: "Small ISR drones grounded; medium drones marginal",
      });
    } else if (f.windSpeedMs >= 5) {
      flags.push({
        time: f.time,
        factor: "wind",
        value: f.windSpeedMs,
        unit: "m/s",
        severity: "low",
        impact: "Reduced endurance for nano/micro drones",
      });
    }

    // Visibility
    if (f.visibilityKm != null && f.visibilityKm < 1) {
      flags.push({
        time: f.time,
        factor: "visibility",
        value: f.visibilityKm,
        unit: "km",
        severity: "high",
        impact: "Direct fire and visual surveillance severely degraded",
      });
    } else if (f.visibilityKm != null && f.visibilityKm < 5) {
      flags.push({
        time: f.time,
        factor: "visibility",
        value: f.visibilityKm,
        unit: "km",
        severity: "medium",
        impact: "Long-range observation impaired",
      });
    }

    // Precipitation
    if (f.precipitationMm >= 5) {
      flags.push({
        time: f.time,
        factor: "precipitation",
        value: f.precipitationMm,
        unit: "mm/h",
        severity: "medium",
        impact: "Cross-country mobility degraded; rotary-wing limited",
      });
    }

    // Temperature
    if (f.temperatureC <= -20) {
      flags.push({
        time: f.time,
        factor: "temperature",
        value: f.temperatureC,
        unit: "°C",
        severity: "high",
        impact: "Personnel cold-injury risk; battery performance severely reduced",
      });
    } else if (f.temperatureC <= 0) {
      flags.push({
        time: f.time,
        factor: "temperature",
        value: f.temperatureC,
        unit: "°C",
        severity: "low",
        impact: "Ground likely frozen — improved cross-country mobility",
      });
    }

    // Cloud cover relevant for air/satellite imaging
    if (f.cloudCoverPct != null && f.cloudCoverPct >= 80) {
      flags.push({
        time: f.time,
        factor: "cloud",
        value: f.cloudCoverPct,
        unit: "%",
        severity: "medium",
        impact: "Optical satellite imagery and air observation blocked",
      });
    }
  }
  return flags;
}

async function fetchOpenMeteo(lat: number, lon: number): Promise<WeatherForecastPoint[]> {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", lat.toString());
  url.searchParams.set("longitude", lon.toString());
  url.searchParams.set(
    "hourly",
    [
      "temperature_2m",
      "precipitation",
      "wind_speed_10m",
      "wind_gusts_10m",
      "wind_direction_10m",
      "cloud_cover",
      "visibility",
      "relative_humidity_2m",
    ].join(","),
  );
  url.searchParams.set("wind_speed_unit", "ms");
  url.searchParams.set("forecast_days", "5");

  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const data = (await res.json()) as {
    hourly: {
      time: string[];
      temperature_2m: number[];
      precipitation: number[];
      wind_speed_10m: number[];
      wind_gusts_10m: number[];
      wind_direction_10m: number[];
      cloud_cover: number[];
      visibility: number[];
      relative_humidity_2m: number[];
    };
  };

  const h = data.hourly;
  return h.time.map((t, i) => ({
    time: t,
    temperatureC: h.temperature_2m[i],
    windSpeedMs: h.wind_speed_10m[i],
    windGustMs: h.wind_gusts_10m[i],
    windDirectionDeg: h.wind_direction_10m[i],
    precipitationMm: h.precipitation[i],
    visibilityKm: h.visibility[i] != null ? h.visibility[i] / 1000 : undefined,
    cloudCoverPct: h.cloud_cover[i],
    humidityPct: h.relative_humidity_2m[i],
  }));
}

export function registerWeatherRoutes(app: Hono) {
  app.get("/api/weather", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    let center: [number, number] | null = null;
    if (bbox) center = bboxCenter(bbox);
    else if (Number.isFinite(lat) && Number.isFinite(lon)) center = [lon, lat];
    if (!center) {
      return c.json({ error: "either bbox or lat/lon query params required" }, 400);
    }

    try {
      const cacheKey = TtlCache.key("weather", center[0].toFixed(3), center[1].toFixed(3));
      const cached = cache.get<WeatherAnalysis>(cacheKey);
      if (cached) {
        const src = cached.source.startsWith("fmi") ? "fmi-open-data" : "open-meteo";
        sourceTracker.mark(src, "available", `cached · ${cached.forecast.length} pts`);
        return c.json(cached);
      }

      let forecast: WeatherForecastPoint[];
      let sourceName: string;

      // For Finland, try FMI first (higher resolution Harmonie model)
      if (isFinlandCoords(center[0], center[1])) {
        try {
          forecast = await fetchFmiForecast(center[1], center[0]);
          sourceName = "fmi-harmonie";
          sourceTracker.mark(
            "fmi-open-data",
            "available",
            `${forecast.length} hourly points from FMI Harmonie`,
          );
        } catch (fmiErr) {
          // Fallback to Open-Meteo
          console.warn("[weather] FMI failed, falling back to Open-Meteo:", fmiErr instanceof Error ? fmiErr.message : fmiErr);
          forecast = await fetchOpenMeteo(center[1], center[0]);
          sourceName = "open-meteo";
          sourceTracker.mark(
            "fmi-open-data",
            "unavailable",
            fmiErr instanceof Error ? fmiErr.message : String(fmiErr),
          );
          sourceTracker.mark(
            "open-meteo",
            "available",
            `fallback · ${forecast.length} hourly points`,
            "fmi-open-data",
          );
        }
      } else {
        forecast = await fetchOpenMeteo(center[1], center[0]);
        sourceName = "open-meteo";
        sourceTracker.mark(
          "open-meteo",
          "available",
          `${forecast.length} hourly points, global coverage`,
        );
      }

      const impacts = evaluateImpacts(forecast);
      const analysis: WeatherAnalysis = {
        forecast,
        impacts,
        source: sourceName,
        retrievedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, analysis, TTL.WEATHER);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("open-meteo", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
