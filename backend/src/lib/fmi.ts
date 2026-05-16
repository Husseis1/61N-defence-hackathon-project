import { XMLParser } from "fast-xml-parser";
import type { WeatherForecastPoint } from "@ipb/shared";

const FMI_WFS_URL = "https://opendata.fmi.fi/wfs/eng";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) => name === "BsWfs:BsWfsElement" || name === "wfs:member",
});

/**
 * Fetch hourly weather forecast from FMI Harmonie model (simple feature format).
 * Returns data in the same WeatherForecastPoint shape as Open-Meteo.
 */
export async function fetchFmiForecast(
  lat: number,
  lon: number,
): Promise<WeatherForecastPoint[]> {
  const params = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    storedquery_id: "fmi::forecast::harmonie::surface::point::simple",
    latlon: `${lat.toFixed(4)},${lon.toFixed(4)}`,
    parameters: "Temperature,WindSpeedMS,WindGust,WindDirection,Precipitation1h,Visibility,TotalCloudCover,Humidity",
    timestep: "60",
  });

  const res = await fetch(`${FMI_WFS_URL}?${params}`, {
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: "application/xml" },
  });
  if (!res.ok) throw new Error(`FMI forecast HTTP ${res.status}`);

  const xml = await res.text();
  return parseFmiSimpleFeatures(xml);
}

/**
 * Fetch recent observations from the nearest FMI station.
 */
export async function fetchFmiObservations(
  lat: number,
  lon: number,
): Promise<WeatherForecastPoint[]> {
  const params = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    storedquery_id: "fmi::observations::weather::simple",
    latlon: `${lat.toFixed(4)},${lon.toFixed(4)}`,
    parameters: "temperature,windspeedms,windgust,winddirection,precipitation1h,visibility,totalcloudcover,humidity",
    timestep: "60",
    maxlocations: "1",
  });

  const res = await fetch(`${FMI_WFS_URL}?${params}`, {
    signal: AbortSignal.timeout(15_000),
    headers: { Accept: "application/xml" },
  });
  if (!res.ok) throw new Error(`FMI observations HTTP ${res.status}`);

  const xml = await res.text();
  return parseFmiSimpleFeatures(xml);
}

/**
 * Parse FMI BsWfsElement simple features XML into WeatherForecastPoint[].
 *
 * Each BsWfsElement has:
 *   <BsWfs:Time>2024-01-15T12:00:00Z</BsWfs:Time>
 *   <BsWfs:ParameterName>Temperature</BsWfs:ParameterName>
 *   <BsWfs:ParameterValue>-5.2</BsWfs:ParameterValue>
 */
function parseFmiSimpleFeatures(xml: string): WeatherForecastPoint[] {
  const doc = xmlParser.parse(xml);

  // Navigate to the member array
  const members: any[] =
    doc?.["wfs:FeatureCollection"]?.["wfs:member"] ?? [];

  // Group by timestamp
  const byTime = new Map<string, Map<string, number>>();

  for (const m of members) {
    const elArr = m?.["BsWfs:BsWfsElement"];
    // isArray config means this is always an array; handle both cases for safety
    const elements = Array.isArray(elArr) ? elArr : elArr ? [elArr] : [];
    for (const el of elements) {
      const time: string = el["BsWfs:Time"];
      const paramName: string = (el["BsWfs:ParameterName"] ?? "").toLowerCase();
      const rawValue = parseFloat(el["BsWfs:ParameterValue"]);
      if (!time || !paramName || !Number.isFinite(rawValue)) continue;

      let params = byTime.get(time);
      if (!params) {
        params = new Map();
        byTime.set(time, params);
      }
      params.set(paramName, rawValue);
    }
  }

  const points: WeatherForecastPoint[] = [];

  for (const [time, params] of byTime) {
    points.push({
      time,
      temperatureC: params.get("temperature") ?? 0,
      windSpeedMs: params.get("windspeedms") ?? 0,
      windGustMs: params.get("windgust") ?? undefined,
      windDirectionDeg: params.get("winddirection") ?? undefined,
      precipitationMm: params.get("precipitation1h") ?? 0,
      visibilityKm: params.has("visibility")
        ? (params.get("visibility")! / 1000)
        : undefined,
      cloudCoverPct: params.get("totalcloudcover") ?? undefined,
      humidityPct: params.get("humidity") ?? undefined,
    });
  }

  // Sort chronologically
  points.sort((a, b) => a.time.localeCompare(b.time));
  return points;
}
